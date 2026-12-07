import fs from "fs";
import imagekit from "../configs/imageKit.js";
import Post from "../models/Post.js";
import User from "../models/User.js";
import Comment from "../models/Comment.js";
import { createInboxItem } from "./inboxController.js";

// Add Post
export const addPost = async (req, res) => {
    try {
        const { userId } = req;
        const { content, post_type } = req.body;
        const images = req.files

        let image_urls = []

        if(images.length){
            image_urls = await Promise.all(
                images.map(async (image) => {
                    const fileBuffer = fs.readFileSync(image.path)
                     const response = await imagekit.upload({
                            file: fileBuffer,
                            fileName: image.originalname,
                            folder: "posts",
                        })

                        const url = imagekit.url({
                            path: response.filePath,
                            transformation: [
                                {quality: 'auto'},
                                { format: 'webp' },
                                { width: '1280' }
                            ]
                        })
                        return url
                })
            )
        }

        await Post.create({
            user: userId,
            content,
            image_urls,
            post_type
        })
        res.json({ success: true, message: "Post created successfully" });
    } catch (error) {
        console.log(error);
        res.json({ success: false, message: error.message });
    }
}

// Get Posts
export const getFeedPosts = async (req, res) =>{
    try {
        const { userId } = req
        const user = await User.findById(userId)

        // User connections and followings 
        const userIds = [userId, ...user.connections, ...user.following]
        const posts = await Post.find({user: {$in: userIds}}).populate('user').sort({createdAt: -1});

        res.json({ success: true, posts})
    } catch (error) {
        console.log(error);
        res.json({ success: false, message: error.message });
    }
}

// Like Post
export const likePost = async (req, res) =>{
    try {
        const { userId } = req
        const { postId } = req.body;

        const post = await Post.findById(postId)

        if(post.likes_count.includes(userId)){
            post.likes_count = post.likes_count.filter(user => user !== userId)
            await post.save()
            res.json({ success: true, message: 'Post unliked' });
        }else{
            post.likes_count.push(userId)
            await post.save()
            // Create inbox item for post like (only if not own post)
            if(post.user !== userId) {
                await createInboxItem(post.user, 'post_like', postId, 'post', userId);
            }
            res.json({ success: true, message: 'Post liked' });
        }

    } catch (error) {
        console.log(error);
        res.json({ success: false, message: error.message });
    }
}

// Add Comment
export const addComment = async (req, res) => {
    try {
        const { userId } = req;
        const { postId, content } = req.body;

        if (!content || content.trim().length === 0) {
            return res.json({ success: false, message: 'Comment cannot be empty' });
        }

        // Create comment
        const comment = await Comment.create({
            post: postId,
            user: userId,
            content: content.trim()
        });

        // Increment post comment count
        const post = await Post.findById(postId);
        post.comments_count += 1;
        await post.save();

        // Create inbox notification (only if not own post)
        if (post.user !== userId) {
            await createInboxItem(post.user, 'post_comment', postId, 'post', userId);
        }

        // Populate user data for response
        await comment.populate('user');

        res.json({ success: true, message: 'Comment added', comment });
    } catch (error) {
        console.log(error);
        res.json({ success: false, message: error.message });
    }
}

// Get Comments for a Post
export const getComments = async (req, res) => {
    try {
        const { postId } = req.params;

        const comments = await Comment.find({ post: postId })
            .populate('user')
            .sort({ createdAt: -1 });

        res.json({ success: true, comments });
    } catch (error) {
        console.log(error);
        res.json({ success: false, message: error.message });
    }
}

// Delete Comment
export const deleteComment = async (req, res) => {
    try {
        const { userId } = req;
        const { commentId } = req.body;

        const comment = await Comment.findById(commentId);

        if (!comment) {
            return res.json({ success: false, message: 'Comment not found' });
        }

        // Only comment owner can delete
        if (comment.user !== userId) {
            return res.json({ success: false, message: 'Unauthorized' });
        }

        // Decrement post comment count
        await Post.findByIdAndUpdate(comment.post, { $inc: { comments_count: -1 } });

        // Delete comment
        await Comment.findByIdAndDelete(commentId);

        res.json({ success: true, message: 'Comment deleted' });
    } catch (error) {
        console.log(error);
        res.json({ success: false, message: error.message });
    }
}

// Share Post
export const sharePost = async (req, res) => {
    try {
        const { userId } = req;
        const { postId } = req.body;

        const post = await Post.findById(postId);

        if (!post) {
            return res.json({ success: false, message: 'Post not found' });
        }

        // Check if already shared
        if (post.shares_count.includes(userId)) {
            post.shares_count = post.shares_count.filter(user => user !== userId);
            await post.save();
            res.json({ success: true, message: 'Post unshared' });
        } else {
            post.shares_count.push(userId);
            await post.save();
            res.json({ success: true, message: 'Post shared' });
        }

    } catch (error) {
        console.log(error);
        res.json({ success: false, message: error.message });
    }
}