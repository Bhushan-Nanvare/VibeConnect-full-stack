import React, { useState, useEffect } from 'react'
import { X, Send, Trash2 } from 'lucide-react'
import moment from 'moment'
import { useAuth } from '../context/AuthContext'
import { useSelector } from 'react-redux'
import api from '../api/axios'
import toast from 'react-hot-toast'

const CommentModal = ({ post, isOpen, onClose, onCommentAdded }) => {
  const [comments, setComments] = useState([])
  const [newComment, setNewComment] = useState('')
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const { getToken } = useAuth()
  const currentUser = useSelector((state) => state.user.value)

  useEffect(() => {
    if (isOpen && post) {
      fetchComments()
    }
  }, [isOpen, post])

  const fetchComments = async () => {
    try {
      setLoading(true)
      const token = await getToken()
      const { data } = await api.get(`/api/post/${post._id}/comments`, {
        headers: { Authorization: `Bearer ${token}` }
      })

      if (data.success) {
        setComments(data.comments)
      } else {
        toast.error(data.message)
      }
    } catch (error) {
      toast.error(error.message)
    } finally {
      setLoading(false)
    }
  }

  const handleAddComment = async (e) => {
    e.preventDefault()
    
    if (!newComment.trim()) {
      toast.error('Comment cannot be empty')
      return
    }

    try {
      setSubmitting(true)
      const token = await getToken()
      const { data } = await api.post('/api/post/comment', {
        postId: post._id,
        content: newComment.trim()
      }, {
        headers: { Authorization: `Bearer ${token}` }
      })

      if (data.success) {
        setComments([data.comment, ...comments])
        setNewComment('')
        toast.success('Comment added')
        onCommentAdded && onCommentAdded()
      } else {
        toast.error(data.message)
      }
    } catch (error) {
      toast.error(error.message)
    } finally {
      setSubmitting(false)
    }
  }

  const handleDeleteComment = async (commentId) => {
    try {
      const token = await getToken()
      const { data } = await api.delete('/api/post/comment', {
        data: { commentId },
        headers: { Authorization: `Bearer ${token}` }
      })

      if (data.success) {
        setComments(comments.filter(c => c._id !== commentId))
        toast.success('Comment deleted')
        onCommentAdded && onCommentAdded()
      } else {
        toast.error(data.message)
      }
    } catch (error) {
      toast.error(error.message)
    }
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-2xl max-h-[80vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-gray-200">
          <h2 className="text-lg font-semibold text-slate-800">Comments</h2>
          <button
            onClick={onClose}
            className="text-gray-500 hover:text-gray-700 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Post Preview */}
        <div className="p-4 border-b border-gray-200 bg-gray-50">
          <div className="flex items-start gap-3">
            <img
              src={post.user.profile_picture}
              alt={post.user.full_name}
              className="w-10 h-10 rounded-full"
            />
            <div className="flex-1">
              <div className="font-medium text-sm text-slate-800">{post.user.full_name}</div>
              <p className="text-sm text-gray-600 line-clamp-2">{post.content}</p>
            </div>
          </div>
        </div>

        {/* Comments List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {loading ? (
            <div className="text-center text-gray-500 py-8">Loading comments...</div>
          ) : comments.length === 0 ? (
            <div className="text-center text-gray-500 py-8">
              No comments yet. Be the first to comment!
            </div>
          ) : (
            comments.map((comment) => (
              <div key={comment._id} className="flex gap-3">
                <img
                  src={comment.user.profile_picture}
                  alt={comment.user.full_name}
                  className="w-8 h-8 rounded-full flex-shrink-0"
                />
                <div className="flex-1 bg-gray-100 rounded-lg p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-medium text-sm text-slate-800">
                        {comment.user.full_name}
                      </div>
                      <p className="text-sm text-gray-700 mt-1 whitespace-pre-wrap">
                        {comment.content}
                      </p>
                      <span className="text-xs text-gray-500 mt-1 block">
                        {moment(comment.createdAt).fromNow()}
                      </span>
                    </div>
                    {comment.user._id === currentUser._id && (
                      <button
                        onClick={() => handleDeleteComment(comment._id)}
                        className="text-gray-400 hover:text-red-500 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Add Comment Form */}
        <form onSubmit={handleAddComment} className="p-4 border-t border-gray-200">
          <div className="flex gap-3">
            <img
              src={currentUser.profile_picture}
              alt={currentUser.full_name}
              className="w-8 h-8 rounded-full flex-shrink-0"
            />
            <div className="flex-1 flex gap-2">
              <input
                type="text"
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder="Write a comment..."
                className="flex-1 px-4 py-2 border border-gray-300 rounded-full focus:outline-none focus:ring-2 focus:ring-indigo-500"
                disabled={submitting}
              />
              <button
                type="submit"
                disabled={submitting || !newComment.trim()}
                className="px-4 py-2 bg-indigo-600 text-white rounded-full hover:bg-indigo-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}

export default CommentModal
