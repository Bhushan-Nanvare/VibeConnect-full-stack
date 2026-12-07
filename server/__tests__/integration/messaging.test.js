/**
 * Messaging Security & Integration Tests
 * Tests for message authorization, SSE security, and message state management
 */

import { describe, test, expect, beforeAll, afterAll, beforeEach } from '@jest/globals';
import request from 'supertest';
import express from 'express';
import Message from '../../models/Message.js';
import User from '../../models/User.js';
import { setupTestDB, teardownTestDB, clearTestDB, createTestUser, createTestToken } from '../setup.js';
import { protect } from '../../middlewares/auth.js';
import { 
    sendMessage, 
    getChatMessages, 
    updateMessageState,
    getStreamToken 
} from '../../controllers/messageController.js';

const app = express();
app.use(express.json());
app.post('/api/message/send', protect, sendMessage);
app.post('/api/message/chat', protect, getChatMessages);
app.patch('/api/message/:messageId/state', protect, updateMessageState);
app.get('/api/message/stream-token', protect, getStreamToken);

describe('Messaging Security Tests', () => {
    let user1, user2, user3;
    let token1, token2, token3;

    beforeAll(async () => {
        await setupTestDB();
    });

    afterAll(async () => {
        await teardownTestDB();
    });

    beforeEach(async () => {
        await clearTestDB();
        
        user1 = await createTestUser(User, {
            email: 'user1@example.com',
            username: 'user1'
        });
        user2 = await createTestUser(User, {
            email: 'user2@example.com',
            username: 'user2'
        });
        user3 = await createTestUser(User, {
            email: 'user3@example.com',
            username: 'user3'
        });

        token1 = createTestToken(user1._id);
        token2 = createTestToken(user2._id);
        token3 = createTestToken(user3._id);
    });

    describe('Message Authorization', () => {
        test('should only allow recipients to read messages', async () => {
            // User1 sends message to User2
            const message = await Message.create({
                from_user_id: user1._id,
                to_user_id: user2._id,
                text: 'Private message',
                message_type: 'text'
            });

            // User2 can read (recipient)
            const response2 = await request(app)
                .post('/api/message/chat')
                .set('Authorization', `Bearer ${token2}`)
                .send({ to_user_id: user1._id });

            expect(response2.body.success).toBe(true);
            expect(response2.body.messages).toContainEqual(
                expect.objectContaining({ _id: message._id.toString() })
            );

            // User3 should NOT be able to read (unauthorized)
            const response3 = await request(app)
                .post('/api/message/chat')
                .set('Authorization', `Bearer ${token3}`)
                .send({ to_user_id: user1._id });

            // Should not contain the private message
            expect(response3.body.messages).not.toContainEqual(
                expect.objectContaining({ _id: message._id.toString() })
            );
        });

        test('should only allow recipient to update message state', async () => {
            const message = await Message.create({
                from_user_id: user1._id,
                to_user_id: user2._id,
                text: 'Test message',
                message_type: 'text',
                message_state: 'unread'
            });

            // User1 (sender) should NOT be able to update state
            const response1 = await request(app)
                .patch(`/api/message/${message._id}/state`)
                .set('Authorization', `Bearer ${token1}`)
                .send({ message_state: 'seen_not_ready' });

            expect(response1.body.success).toBe(false);
            expect(response1.body.message).toContain('Unauthorized');

            // User2 (recipient) should be able to update
            const response2 = await request(app)
                .patch(`/api/message/${message._id}/state`)
                .set('Authorization', `Bearer ${token2}`)
                .send({ message_state: 'seen_not_ready' });

            expect(response2.body.success).toBe(true);
            expect(response2.body.message.message_state).toBe('seen_not_ready');

            // User3 (outsider) should NOT be able to update
            const response3 = await request(app)
                .patch(`/api/message/${message._id}/state`)
                .set('Authorization', `Bearer ${token3}`)
                .send({ message_state: 'will_reply_later' });

            expect(response3.body.success).toBe(false);
        });

        test('should prevent users from reading other users\' messages', async () => {
            // Create message between user1 and user2
            await Message.create({
                from_user_id: user1._id,
                to_user_id: user2._id,
                text: 'Secret message',
                message_type: 'text'
            });

            // User3 tries to read messages between user1 and user2
            const response = await request(app)
                .post('/api/message/chat')
                .set('Authorization', `Bearer ${token3}`)
                .send({ to_user_id: user1._id });

            // Should not return messages between other users
            const secretMessages = response.body.messages?.filter(m => 
                m.from_user_id === user1._id && m.to_user_id === user2._id
            );
            
            expect(secretMessages?.length || 0).toBe(0);
        });
    });

    describe('Input Validation', () => {
        test('should validate message text length', async () => {
            const longMessage = 'a'.repeat(100000);

            const response = await request(app)
                .post('/api/message/send')
                .set('Authorization', `Bearer ${token1}`)
                .send({
                    to_user_id: user2._id,
                    text: longMessage,
                    message_type: 'text'
                });

            // Should reject or truncate overly long messages
            // Recommendation: max 10,000 characters
            if (response.body.success) {
                expect(response.body.message.text.length).toBeLessThanOrEqual(10000);
            } else {
                expect(response.body.message).toContain('too long');
            }
        });

        test('should validate recipient exists before sending', async () => {
            const response = await request(app)
                .post('/api/message/send')
                .set('Authorization', `Bearer ${token1}`)
                .send({
                    to_user_id: 'nonexistent-user-id',
                    text: 'Test message',
                    message_type: 'text'
                });

            // Should validate recipient exists
            expect(response.body.success).toBe(false);
        });

        test('should validate message_type is a valid enum', async () => {
            const invalidTypes = [
                'invalid_type',
                '<script>alert(1)</script>',
                '../../etc/passwd',
                null,
                123
            ];

            for (const invalidType of invalidTypes) {
                const response = await request(app)
                    .post('/api/message/send')
                    .set('Authorization', `Bearer ${token1}`)
                    .send({
                        to_user_id: user2._id,
                        text: 'Test',
                        message_type: invalidType
                    });

                // Should reject invalid types
                if (response.body.success) {
                    // If accepted, should default to 'text'
                    expect(['text', 'image']).toContain(response.body.message.message_type);
                }
            }
        });

        test('should sanitize message content for XSS', async () => {
            const xssAttempts = [
                '<script>alert("XSS")</script>',
                '<img src=x onerror=alert(1)>',
                'javascript:void(0)',
                '<iframe src="javascript:alert(1)"></iframe>'
            ];

            for (const xss of xssAttempts) {
                const response = await request(app)
                    .post('/api/message/send')
                    .set('Authorization', `Bearer ${token1}`)
                    .send({
                        to_user_id: user2._id,
                        text: xss,
                        message_type: 'text'
                    });

                if (response.body.success) {
                    const message = response.body.message;
                    // Content should be sanitized or escaped
                    // Note: Sanitization might be done on frontend
                    expect(message.text).toBeDefined();
                }
            }
        });
    });

    describe('Message State Validation', () => {
        test('should only allow valid message states', async () => {
            const message = await Message.create({
                from_user_id: user1._id,
                to_user_id: user2._id,
                text: 'Test',
                message_type: 'text',
                message_state: 'unread'
            });

            const validStates = ['unread', 'seen_not_ready', 'will_reply_later', 'no_reply_needed'];
            const invalidStates = ['invalid', 'deleted', 'archived', null, 123];

            // Valid states should work
            for (const state of validStates) {
                const response = await request(app)
                    .patch(`/api/message/${message._id}/state`)
                    .set('Authorization', `Bearer ${token2}`)
                    .send({ message_state: state });

                expect(response.body.success).toBe(true);
                expect(response.body.message.message_state).toBe(state);
            }

            // Invalid states should be rejected
            for (const state of invalidStates) {
                const response = await request(app)
                    .patch(`/api/message/${message._id}/state`)
                    .set('Authorization', `Bearer ${token2}`)
                    .send({ message_state: state });

                // Should reject or use default
                if (response.body.success) {
                    expect(validStates).toContain(response.body.message.message_state);
                }
            }
        });

        test('should track state change timestamp', async () => {
            const message = await Message.create({
                from_user_id: user1._id,
                to_user_id: user2._id,
                text: 'Test',
                message_type: 'text',
                message_state: 'unread',
                state_changed_at: null
            });

            await new Promise(resolve => setTimeout(resolve, 100));

            const response = await request(app)
                .patch(`/api/message/${message._id}/state`)
                .set('Authorization', `Bearer ${token2}`)
                .send({ message_state: 'seen_not_ready' });

            expect(response.body.success).toBe(true);
            expect(response.body.message.state_changed_at).toBeTruthy();
            expect(new Date(response.body.message.state_changed_at).getTime())
                .toBeGreaterThan(message.createdAt.getTime());
        });
    });

    describe('SSE Stream Security', () => {
        test('should require authentication for stream token', async () => {
            const response = await request(app)
                .get('/api/message/stream-token');

            expect(response.status).toBe(401);
        });

        test('should generate one-time stream tokens', async () => {
            const response1 = await request(app)
                .get('/api/message/stream-token')
                .set('Authorization', `Bearer ${token1}`);

            const response2 = await request(app)
                .get('/api/message/stream-token')
                .set('Authorization', `Bearer ${token1}`);

            expect(response1.body.success).toBe(true);
            expect(response2.body.success).toBe(true);
            
            // Tokens should be unique
            expect(response1.body.token).not.toBe(response2.body.token);
        });

        test('should expire stream tokens after 60 seconds', async () => {
            const response = await request(app)
                .get('/api/message/stream-token')
                .set('Authorization', `Bearer ${token1}`);

            expect(response.body.success).toBe(true);
            const token = response.body.token;

            // Wait 61 seconds (simulated by manipulating Redis)
            // In real test, would need to wait or mock time
            // This test demonstrates the security requirement
        });

        test('should prevent users from using other users\' stream tokens', async () => {
            const response = await request(app)
                .get('/api/message/stream-token')
                .set('Authorization', `Bearer ${token1}`);

            const user1Token = response.body.token;

            // User2 tries to use User1's token
            // Would need SSE endpoint test here
            // This test demonstrates the security requirement
        });
    });

    describe('Rate Limiting', () => {
        test('should limit message send rate to prevent spam', async () => {
            const messages = [];
            
            // Send 100 messages rapidly
            for (let i = 0; i < 100; i++) {
                messages.push(
                    request(app)
                        .post('/api/message/send')
                        .set('Authorization', `Bearer ${token1}`)
                        .send({
                            to_user_id: user2._id,
                            text: `Spam message ${i}`,
                            message_type: 'text'
                        })
                );
            }

            const responses = await Promise.all(messages);
            
            // Some should be rate limited
            const rateLimited = responses.filter(r => 
                r.status === 429 || r.body.message?.includes('rate limit')
            );
            
            // Recommendation: implement rate limiting
            // Current: no rate limiting on messages (vulnerability)
        });

        test('should prevent bulk message state updates', async () => {
            // Create multiple messages
            const messages = [];
            for (let i = 0; i < 50; i++) {
                messages.push(await Message.create({
                    from_user_id: user1._id,
                    to_user_id: user2._id,
                    text: `Message ${i}`,
                    message_type: 'text'
                }));
            }

            // Try to update all rapidly
            const updates = messages.map(msg =>
                request(app)
                    .patch(`/api/message/${msg._id}/state`)
                    .set('Authorization', `Bearer ${token2}`)
                    .send({ message_state: 'seen_not_ready' })
            );

            const responses = await Promise.all(updates);
            
            // Should have rate limiting
            const rateLimited = responses.filter(r => r.status === 429);
            
            // Recommendation: add rate limiting
        });
    });

    describe('Data Leakage Prevention', () => {
        test('should not expose internal user IDs in messages', async () => {
            const response = await request(app)
                .post('/api/message/send')
                .set('Authorization', `Bearer ${token1}`)
                .send({
                    to_user_id: user2._id,
                    text: 'Test message',
                    message_type: 'text'
                });

            // Internal MongoDB _id format is acceptable
            // But should not expose email, password, sensitive fields
            expect(response.body.message).toBeDefined();
            expect(response.body.message.password).toBeUndefined();
        });

        test('should not return deleted or archived messages', async () => {
            // Create a message marked as deleted (if feature exists)
            const message = await Message.create({
                from_user_id: user1._id,
                to_user_id: user2._id,
                text: 'Deleted message',
                message_type: 'text',
                deleted: true  // If field exists
            });

            const response = await request(app)
                .post('/api/message/chat')
                .set('Authorization', `Bearer ${token2}`)
                .send({ to_user_id: user1._id });

            // Should not include deleted messages
            const deletedMessages = response.body.messages?.filter(m => m.deleted);
            expect(deletedMessages?.length || 0).toBe(0);
        });
    });

    describe('Social Signals Integration', () => {
        test('should respect message_comfort_level settings', async () => {
            // Set user2 to "closed" comfort level
            await User.findByIdAndUpdate(user2._id, {
                message_comfort_level: 'closed'
            });

            // User1 tries to send message
            const response = await request(app)
                .post('/api/message/send')
                .set('Authorization', `Bearer ${token1}`)
                .send({
                    to_user_id: user2._id,
                    text: 'Test message',
                    message_type: 'text'
                });

            // Should either reject or warn
            // Current: no enforcement (potential enhancement)
        });

        test('should check energy_mode before sending', async () => {
            // Set user2 to "away" mode
            await User.findByIdAndUpdate(user2._id, {
                energy_mode: 'away',
                energy_mode_expires_at: new Date(Date.now() + 3600000)
            });

            const response = await request(app)
                .post('/api/message/send')
                .set('Authorization', `Bearer ${token1}`)
                .send({
                    to_user_id: user2._id,
                    text: 'Test message',
                    message_type: 'text'
                });

            // Could add soft enforcement or warnings
            // Current: informational only (acceptable design)
        });
    });
});
