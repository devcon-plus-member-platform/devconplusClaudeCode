import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeftOutline, DangerTriangleOutline } from 'solar-icon-set'
import { toast } from 'sonner'
import ComingSoonModal from '../../components/ComingSoonModal'
import ComingSoonBadge from '../../components/ComingSoonBadge'
import ConfirmDialog from '../../components/ConfirmDialog'
import { ACCOUNT_DELETED_MESSAGE, canDeleteOwnAccount, deletionConfirmTarget } from '../../lib/accountDeletion'
import { useAuthStore } from '../../stores/useAuthStore'

const COMING_SOON_OPTIONS = ['Profile Visibility', 'Data Export']

// Flower-of-life pattern matching Rewards/Dashboard/Events
const TILE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><circle cx="0" cy="0" r="30" stroke="white" stroke-width="0.8" stroke-opacity="0.10" fill="none"/><circle cx="60" cy="0" r="30" stroke="white" stroke-width="0.8" stroke-opacity="0.10" fill="none"/><circle cx="0" cy="60" r="30" stroke="white" stroke-width="0.8" stroke-opacity="0.10" fill="none"/><circle cx="60" cy="60" r="30" stroke="white" stroke-width="0.8" stroke-opacity="0.10" fill="none"/><circle cx="30" cy="30" r="30" stroke="white" stroke-width="0.8" stroke-opacity="0.10" fill="none"/></svg>`
const PATTERN_BG = `url("data:image/svg+xml,${encodeURIComponent(TILE_SVG)}")`

export default function Privacy() {
  const navigate = useNavigate()
  const deleteAccount = useAuthStore((s) => s.deleteAccount)
  const role = useAuthStore((s) => s.user?.role)
  const username = useAuthStore((s) => s.user?.username ?? null)
  const email = useAuthStore((s) => s.user?.email)
  const [modal, setModal] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  // The last step of the delete dialog: type your username (email if you have none).
  const confirmTarget = email ? deletionConfirmTarget({ username, email }) : null

  const closeDeleteDialog = () => {
    setConfirmDelete(false)
    setDeleteError(null)
  }

  const handleDeleteAccount = async () => {
    setIsDeleting(true)
    setDeleteError(null)
    try {
      await deleteAccount()
      toast.success(ACCOUNT_DELETED_MESSAGE)
      navigate('/sign-in', { replace: true })
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete account.')
      setIsDeleting(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-50 flex flex-col pointer-events-none">
        {/* ── Blue Background Container ── */}
        <div 
          className="bg-primary relative overflow-hidden z-0 pointer-events-auto pb-[24px] pt-14"
          style={{ 
            clipPath: 'ellipse(100% 100% at 50% 0%)',
            backgroundImage: PATTERN_BG,
            backgroundSize: '60px 60px',
            backgroundPosition: 'top center',
            backgroundRepeat: 'repeat'
          }}
        >
          {/* Header Row: Title + Icons */}
          <div className="relative z-10 px-4 pb-4 flex items-center gap-3">
            <button
              onClick={() => navigate(-1)}
              className="w-10 h-10 rounded-full bg-white/20 backdrop-blur-md border border-white/30 flex items-center justify-center active:bg-white/40 transition-colors shadow-sm shrink-0"
            >              <ArrowLeftOutline className="w-5 h-5" color="white" />
            </button>
            <h1 className="text-white text-[24px] font-semibold font-proxima leading-none tracking-tight">
              Privacy & Security
            </h1>
          </div>
        </div>
      </header>

      <div className="px-4 pt-4 space-y-2 pb-24 md:max-w-4xl md:mx-auto">
        {COMING_SOON_OPTIONS.map((opt) => (
          <button
            key={opt}
            onClick={() => setModal(opt)}
            className="w-full bg-white rounded-2xl shadow-card px-4 py-4 flex items-center text-left"
          >
            <span className="flex-1 font-medium text-slate-900 text-md3-body-md">{opt}</span>
            <ComingSoonBadge />
            <span className="ml-2 text-slate-300">›</span>
          </button>
        ))}

        {/* Delete Account */}
        {!canDeleteOwnAccount(role) ? (
          <div className="bg-white rounded-2xl shadow-card px-4 py-4 space-y-1">
            <p className="font-medium text-slate-900 text-md3-body-md">Delete Account</p>
            <p className="text-md3-label-md text-slate-500">
              Super admin accounts can't be deleted here. Ask another super admin to delete it from Admin → Users.
            </p>
          </div>
        ) : (
          <button
            onClick={() => setConfirmDelete(true)}
            className="w-full bg-white rounded-2xl shadow-card border border-red/20 px-4 py-4 flex items-center gap-3 text-left"
          >
            <span className="w-10 h-10 rounded-xl bg-red/10 flex items-center justify-center shrink-0">
              <DangerTriangleOutline color="#EF4444" width={20} height={20} />
            </span>
            <span className="flex-1 min-w-0">
              <span className="block font-semibold text-red text-md3-body-md">Delete Account</span>
              <span className="block text-md3-label-md text-slate-500">Permanently delete your account and data</span>
            </span>
            <span className="text-slate-300">›</span>
          </button>
        )}
      </div>

      {confirmDelete && confirmTarget && (
        <ConfirmDialog
          title="Delete your account?"
          message="This is permanent and can't be undone. This will delete:"
          details={[
            "Your sign-in, so you won't be able to log in again",
            'All your points and points history',
            'Your event registrations and tickets',
            'Your reward claims and profile',
          ]}
          confirmLabel="Yes, Delete"
          loadingLabel="Deleting…"
          tone="danger"
          loading={isDeleting}
          acknowledgement="I understand this can't be undone"
          typeToConfirm={confirmTarget.value}
          typeToConfirmLabel={`To confirm, type your ${confirmTarget.field}`}
          error={deleteError}
          onConfirm={() => void handleDeleteAccount()}
          onCancel={closeDeleteDialog}
        />
      )}

      {modal && <ComingSoonModal feature={modal} onClose={() => setModal(null)} />}
    </div>
  )
}
