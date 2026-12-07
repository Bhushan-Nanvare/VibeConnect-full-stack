import React from 'react'
import { dummyUserData } from '../assets/assets'
import { MapPin, MessageCircle, UserPlus } from 'lucide-react'
import RequestOpennessBadge from './RequestOpennessBadge'
import EnergyModeBadge from './EnergyModeBadge'
import { useDispatch, useSelector } from 'react-redux'
import { useAuth } from '../context/AuthContext'
import { useNavigate } from 'react-router-dom'
import api from '../api/axios'
import toast from 'react-hot-toast'
import { fetchUser } from '../features/user/userSlice'

const UserCard = ({user}) => {

    const currentUser = useSelector((state) => state.user.value)
    const {getToken} = useAuth()
    const dispatch = useDispatch()
    const navigate = useNavigate()

    const handleFollow = async () => {
        try {
            const { data } = await api.post('/api/user/follow', {id: user._id}, {
                headers: { Authorization: `Bearer ${await getToken()}` }
            })
            if (data.success) {
                toast.success(data.message)
                dispatch(fetchUser(await getToken()))
            }else{
                toast.error(data.message)
            }
        } catch (error) {
            toast.error(error.message)
        }
    }

    const handleConnectionRequest = async () => {
        // Always open messages (DMs allowed for everyone)
        navigate('/messages/' + user._id)
    }

  return (
    <div key={user._id} className='p-4 pt-6 flex flex-col justify-between w-72 shadow border border-gray-200 rounded-md'>
        <div className='text-center relative'>
            <div className='relative inline-block'>
                <img 
                    src={user.profile_picture} 
                    alt="" 
                    className='rounded-full w-16 shadow-md mx-auto cursor-pointer hover:ring-2 hover:ring-indigo-300 transition'
                    onClick={() => navigate(`/profile/${user._id}`)}
                />
                {user.energy_mode && user.energy_mode !== 'normal' && (
                  <EnergyModeBadge energyMode={user.energy_mode} expiresAt={user.energy_mode_expires_at} variant='dot' size='xs' />
                )}
            </div>
            <p 
                className='mt-4 font-semibold cursor-pointer hover:text-indigo-600 transition'
                onClick={() => navigate(`/profile/${user._id}`)}
            >
                {user.full_name}
            </p>
            {user.username && <p className='text-gray-500 font-light'>@{user.username}</p>}
            {user.bio && <p className='text-gray-600 mt-2 text-center text-sm px-4'>{user.bio}</p>}
            <RequestOpennessBadge openness={user.request_openness} />
        </div>

        <div className='flex items-center justify-center gap-2 mt-4 text-xs text-gray-600'>
            <div className='flex items-center gap-1 border border-gray-300 rounded-full px-3 py-1'>
                <MapPin className='w-4 h-4'/> {user.location}
            </div>
            <div className='flex items-center gap-1 border border-gray-300 rounded-full px-3 py-1'>
                <span>{user.followers.length}</span> Followers
            </div>
        </div>

        {/* Only show buttons if not viewing own profile */}
        {user._id !== currentUser?._id && (
            <div className='flex mt-4 gap-2'>
                {/* Follow Button */}
                <button onClick={handleFollow} disabled={currentUser?.following.includes(user._id)} className='w-full py-2 rounded-md  flex justify-center items-center gap-2 bg-gradient-to-r from-indigo-500 to-purple-600 hover:from-indigo-600 hover:to-purple-700 active:scale-95 transition text-white cursor-pointer disabled:opacity-50'>
                    <UserPlus className='w-4 h-4'/> {currentUser?.following.includes(user._id) ? 'Following' : 'Follow'}
                </button>
                {/* Message Button - Always shown (DMs) */}
                <button onClick={handleConnectionRequest} className='flex items-center justify-center w-16 border text-slate-500 group rounded-md cursor-pointer active:scale-95 transition hover:border-indigo-500 hover:text-indigo-600'>
                    <MessageCircle className='w-5 h-5 group-hover:scale-105 transition'/>
                </button>
            </div>
        )}
    </div>
  )
}

export default UserCard
