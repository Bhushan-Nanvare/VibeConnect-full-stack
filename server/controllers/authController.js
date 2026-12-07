import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { OAuth2Client } from 'google-auth-library';
import User from '../models/User.js';
import redis from '../configs/redis.js';
import sendEmail from '../configs/nodeMailer.js';

const createToken = (userId) => jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: '7d' })

// Google OAuth client
const googleClient = process.env.GOOGLE_CLIENT_ID 
    ? new OAuth2Client(process.env.GOOGLE_CLIENT_ID)
    : null;

const sendVerificationEmail = async (user) => {
    const token = crypto.randomBytes(32).toString('hex')
    await redis.setEx(`verify:${token}`, 24 * 60 * 60, user._id)

    const link = `${process.env.FRONTEND_URL}/verify-email/${token}`
    
    try {
        await sendEmail({
            to: user.email,
            subject: 'Verify your VibeConnect account',
            body: `<p>Hi ${user.full_name},</p>
            <p>Click <a href="${link}">here</a> to verify your email. This link expires in 24 hours.</p>`
        })
    } catch (error) {
        // If email fails (dev environment), print verification link to console
        console.log('\n📧 EMAIL VERIFICATION LINK (copy this to browser):')
        console.log(link)
        console.log('\n')
    }
}

// Register
export const register = async (req, res) => {
    try {
        const { full_name, password } = req.body
        const email = req.body.email?.toLowerCase().trim()

        if(!full_name || !email || !password){
            return res.json({success: false, message: 'All fields are required'})
        }
        if(password.length < 8){
            return res.json({success: false, message: 'Password must be at least 8 characters'})
        }
        if(await User.findOne({email})){
            return res.json({success: false, message: 'This email is already registered'})
        }

        let username = email.split('@')[0]
        if(await User.findOne({username})){
            username = username + Math.floor(Math.random() * 10000)
        }

        const user = await User.create({
            full_name,
            email,
            username,
            password: await bcrypt.hash(password, 10),
            profile_picture: `https://ui-avatars.com/api/?name=${encodeURIComponent(full_name)}&background=random`,
            email_verified: process.env.NODE_ENV === 'development' ? true : false // Auto-verify in dev mode
        })

        await sendVerificationEmail(user)
        
        if(process.env.NODE_ENV === 'development') {
            // In development, auto-login after registration
            res.json({success: true, message: 'Account created successfully!', token: createToken(user._id)})
        } else {
            res.json({success: true, message: 'Account created! Check your email to verify your account.'})
        }
    } catch (error) {
        console.log(error);
        res.json({success: false, message: error.message})
    }
}

// Login
export const login = async (req, res) => {
    try {
        const { password } = req.body
        const email = req.body.email?.toLowerCase().trim()

        const user = await User.findOne({email}).select('+password')
        if(!user || !password || !user.password || !(await bcrypt.compare(password, user.password))){
            return res.json({success: false, message: 'Invalid email or password'})
        }

        if(!user.email_verified){
            await sendVerificationEmail(user)
            return res.json({success: false, message: 'Please verify your email first. We sent you a new link.'})
        }

        res.json({success: true, token: createToken(user._id)})
    } catch (error) {
        console.log(error);
        res.json({success: false, message: error.message})
    }
}

// Verify Email
export const verifyEmail = async (req, res) => {
    try {
        const userId = await redis.getDel(`verify:${req.body.token}`)
        if(!userId){
            return res.json({success: false, message: 'This link is invalid or has expired'})
        }

        await User.findByIdAndUpdate(userId, {email_verified: true})
        res.json({success: true, message: 'Email verified!', token: createToken(userId)})
    } catch (error) {
        console.log(error);
        res.json({success: false, message: error.message})
    }
}

// Forgot Password
export const forgotPassword = async (req, res) => {
    try {
        const email = req.body.email?.toLowerCase().trim()
        const user = await User.findOne({email})

        if(user){
            const token = crypto.randomBytes(32).toString('hex')
            await redis.setEx(`reset:${token}`, 60 * 60, user._id)

            const link = `${process.env.FRONTEND_URL}/reset-password/${token}`
            await sendEmail({
                to: user.email,
                subject: 'Reset your VibeConnect password',
                body: `<p>Hi ${user.full_name},</p>
                <p>Click <a href="${link}">here</a> to choose a new password. This link expires in 1 hour.</p>
                <p>If you didn't ask for this, you can ignore this email.</p>`
            })
        }

        // Same reply either way, so nobody can check which emails are registered
        res.json({success: true, message: 'If this email is registered, a reset link has been sent.'})
    } catch (error) {
        console.log(error);
        res.json({success: false, message: error.message})
    }
}

// Reset Password
export const resetPassword = async (req, res) => {
    try {
        const { token, password } = req.body

        if(!password || password.length < 8){
            return res.json({success: false, message: 'Password must be at least 8 characters'})
        }

        const userId = await redis.getDel(`reset:${token}`)
        if(!userId){
            return res.json({success: false, message: 'This link is invalid or has expired'})
        }

        await User.findByIdAndUpdate(userId, {
            password: await bcrypt.hash(password, 10),
            email_verified: true
        })
        res.json({success: true, message: 'Password updated! You can log in now.'})
    } catch (error) {
        console.log(error);
        res.json({success: false, message: error.message})
    }
}

// Google OAuth Login
export const googleLogin = async (req, res) => {
    try {
        const { credential } = req.body;

        if (!googleClient) {
            return res.status(400).json({
                success: false,
                message: 'Google OAuth is not configured. Please add GOOGLE_CLIENT_ID to environment variables.'
            });
        }

        // Verify the Google token
        const ticket = await googleClient.verifyIdToken({
            idToken: credential,
            audience: process.env.GOOGLE_CLIENT_ID,
        });

        const payload = ticket.getPayload();
        const { email, name, picture, email_verified, sub: googleId } = payload;

        if (!email_verified) {
            return res.json({
                success: false,
                message: 'Please use a verified Google account'
            });
        }

        // Check if user already exists
        let user = await User.findOne({ email: email.toLowerCase() });

        if (user) {
            // User exists - log them in
            // Update profile picture if they don't have one or it's the default avatar
            if (!user.profile_picture || user.profile_picture.includes('ui-avatars.com')) {
                user.profile_picture = picture;
                await user.save();
            }

            return res.json({
                success: true,
                token: createToken(user._id),
                message: 'Welcome back!'
            });
        }

        // Create new user with Google account
        let username = email.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '_');
        
        // Check if username exists and make it unique
        const existingUsername = await User.findOne({ username });
        if (existingUsername) {
            username = username + Math.floor(Math.random() * 10000);
        }

        user = await User.create({
            full_name: name,
            email: email.toLowerCase(),
            username,
            email_verified: true, // Google email is already verified
            profile_picture: picture || `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=random`,
            // No password - Google OAuth users don't need one
            password: null
        });

        res.json({
            success: true,
            token: createToken(user._id),
            message: 'Account created successfully! Welcome to VibeConnect.'
        });

    } catch (error) {
        console.error('Google login error:', error);
        res.status(400).json({
            success: false,
            message: 'Failed to authenticate with Google. Please try again.'
        });
    }
}

