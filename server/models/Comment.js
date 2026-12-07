import mongoose from 'mongoose';

const commentSchema = new mongoose.Schema({
    post: {type: String, ref: 'Post', required: true},
    user: {type: String, ref: 'User', required: true},
    content: {type: String, required: true, trim: true},
}, {timestamps: true, minimize: false})

// Index for efficient queries
commentSchema.index({ post: 1, createdAt: -1 });
commentSchema.index({ user: 1 });

const Comment = mongoose.model('Comment', commentSchema)

export default Comment;
