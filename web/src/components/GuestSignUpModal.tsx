import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { LockOutline } from 'solar-icon-set'
import { slideUp, backdrop } from '../lib/animation'

// Sign-up gate shown when a guest tries a member-only action (redeem a reward,
// start a mission). Shared by the Rewards and Missions pages.

interface GuestSignUpModalProps {
  open: boolean
  message: string
  returnTo: string
  onClose: () => void
}

export default function GuestSignUpModal({ open, message, returnTo, onClose }: GuestSignUpModalProps) {
  const navigate = useNavigate()
  const returnToParam = encodeURIComponent(returnTo)

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            className="fixed inset-0 bg-black/50 z-[60]"
            variants={backdrop}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={onClose}
          />
          <div className="fixed inset-0 z-[70] flex flex-col justify-end md:items-center md:justify-center pointer-events-none">
          <motion.div
            className="pointer-events-auto w-full bg-white rounded-t-[24px] overflow-hidden md:max-h-[85vh] md:max-w-md md:rounded-3xl md:overflow-y-auto"
            variants={slideUp}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-6 flex flex-col items-center text-center">
              <div className="w-14 h-14 bg-primary/10 rounded-full flex items-center justify-center mb-4">
                <LockOutline className="w-7 h-7" color="rgb(var(--color-primary))" />
              </div>
              <h2 className="text-[18px] font-proxima font-bold text-slate-900 mb-2">
                Sign up to continue
              </h2>
              <p className="text-[14px] text-slate-500 font-proxima leading-relaxed mb-6">
                {message}
              </p>

              <motion.button
                onClick={() => navigate(`/sign-up?returnTo=${returnToParam}`)}
                className="w-full py-3.5 bg-primary text-white rounded-full font-proxima font-bold text-[15px] hover:opacity-90 transition-opacity"
                whileTap={{ scale: 0.97 }}
                transition={{ type: 'spring', stiffness: 400, damping: 25 }}
              >
                Sign Up
              </motion.button>
              <motion.button
                onClick={() => navigate(`/sign-in?returnTo=${returnToParam}`)}
                className="w-full py-3.5 mt-2 text-slate-500 font-proxima font-semibold text-[14px]"
                whileTap={{ scale: 0.97 }}
              >
                I already have an account
              </motion.button>
            </div>
          </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>,
    document.body
  )
}
