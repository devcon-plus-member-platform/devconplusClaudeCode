import { useCallback, useEffect, useMemo, useState } from 'react'
import { TrashBinTrashOutline, CloseCircleLineDuotone, LetterOutline, CaseOutline, CalendarOutline, StarOutline, MagniferOutline, AltArrowUpOutline, AltArrowDownOutline } from 'solar-icon-set'
import { AnimatePresence, motion } from 'framer-motion'
import { toast } from 'sonner'
import { apiFetch } from '../../lib/api'
import { adminDeleteNotice, canAdminDeleteUser, deletionConfirmTarget } from '../../lib/accountDeletion'
import { ROLE_DISPLAY_NAMES } from '../../lib/constants'
import { useAuthStore } from '../../stores/useAuthStore'
import Pagination from '../../components/Pagination'
import ConfirmDialog from '../../components/ConfirmDialog'

import type { DeleteAccountResult, Profile, UserRole, PointTransaction } from '@devcon-plus/supabase'

const ROLES: UserRole[] = ['member', 'chapter_officer', 'hq_admin', 'super_admin']

type RoleFilter = UserRole | 'all'
const ROLE_FILTERS: RoleFilter[] = ['all', ...ROLES]

type SortColumn = 'name' | 'email' | 'role' | 'points'
type SortDir = 'asc' | 'desc'

const PAGE_SIZE = 10

/**
 * GET /api/admin/users returns one page, the total number of matches, and exact
 * per-role counts from Postgres. `rows.length` is only ever this page — never
 * use it as a total (that bug is why the pills read "All 1000" against 1089).
 */
interface UsersResponse {
  rows: Profile[]
  total: number
  roleCounts: Record<string, number>
}

function getRolePillClass(role: string): string {
  switch (role) {
    case 'chapter_officer': return 'bg-blue/10 text-blue'
    case 'hq_admin': return 'bg-gold/10 text-gold'
    case 'super_admin': return 'bg-promoted/10 text-promoted'
    default: return 'bg-slate-100 text-slate-600'
  }
}

function getUserInitials(fullName: string): string {
  return fullName
    .split(' ')
    .slice(0, 2)
    .map((n) => n[0] ?? '')
    .join('')
    .toUpperCase()
}

export default function AdminUsers() {
  const currentUser = useAuthStore((s) => s.user)
  const isSuperAdmin = currentUser?.role === 'super_admin'
  // Only a super_admin may grant or modify super_admin status (backend-enforced too).
  const assignableRoles = isSuperAdmin ? ROLES : ROLES.filter((r) => r !== 'super_admin')

  const [users, setUsers] = useState<Profile[]>([])
  const [total, setTotal] = useState(0)
  const [roleCounts, setRoleCounts] = useState<Record<string, number>>({})
  const [page, setPage] = useState(1)
  const [isLoading, setIsLoading] = useState(true)
  const [isFetching, setIsFetching] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<Profile | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [selectedUser, setSelectedUser] = useState<Profile | null>(null)
  const [userTxns, setUserTxns] = useState<PointTransaction[]>([])
  const [txnsLoading, setTxnsLoading] = useState(false)
  const [search, setSearch] = useState('')
  // Debounced copy of `search` — the query it drives goes to the server now, so
  // it must not fire on every keystroke.
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all')
  const [sortColumn, setSortColumn] = useState<SortColumn | null>(null)
  const [sortDir, setSortDir] = useState<SortDir>('asc')

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search)
      setPage(1)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [search])

  // Search, role filter, sort and paging all happen in Postgres: the browser only
  // ever holds one page, so it cannot filter or sort the full set itself.
  const load = useCallback(async () => {
    setIsFetching(true)
    const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) })
    const term = debouncedSearch.trim()
    if (term) params.set('search', term)
    if (roleFilter !== 'all') params.set('role', roleFilter)
    if (sortColumn) {
      params.set('sort', sortColumn)
      params.set('dir', sortDir)
    }
    try {
      const data = await apiFetch<UsersResponse>(`/api/admin/users?${params.toString()}`)
      setUsers(data.rows)
      setTotal(data.total)
      setRoleCounts(data.roleCounts)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load users')
    } finally {
      setIsLoading(false)
      setIsFetching(false)
    }
  }, [page, debouncedSearch, roleFilter, sortColumn, sortDir])

  useEffect(() => { void load() }, [load])

  // Deleting the last row of the last page (or narrowing a filter) can leave the
  // active page out of range — walk back rather than showing an empty table.
  useEffect(() => {
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
    if (page > totalPages) setPage(totalPages)
  }, [total, page])

  // Server-driven stand-in for usePagination's controller, which only knows how
  // to slice an already-loaded array.
  const pagination = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
    const safePage = Math.min(page, totalPages)
    const goTo = (next: number) => setPage(Math.min(Math.max(1, next), totalPages))
    return {
      page: safePage,
      totalPages,
      totalItems: total,
      pageSize: PAGE_SIZE,
      startIndex: total === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1,
      endIndex: Math.min(safePage * PAGE_SIZE, total),
      setPage: goTo,
      nextPage: () => goTo(safePage + 1),
      prevPage: () => goTo(safePage - 1),
    }
  }, [page, total])


  // Click cycles a column: asc → desc → back to default (newest first).
  const handleSort = (col: SortColumn) => {
    setPage(1)
    if (sortColumn !== col) {
      setSortColumn(col)
      setSortDir('asc')
    } else if (sortDir === 'asc') {
      setSortDir('desc')
    } else {
      setSortColumn(null)
      setSortDir('asc')
    }
  }

  const sortIcon = (col: SortColumn) => {
    if (sortColumn !== col) return null
    return sortDir === 'asc'
      ? <AltArrowUpOutline color="#1152D4" width={14} height={14} />
      : <AltArrowDownOutline color="#1152D4" width={14} height={14} />
  }

  const openUser = async (user: Profile) => {
    setSelectedUser(user)
    setUserTxns([])
    setTxnsLoading(true)
    try {
      const data = await apiFetch<PointTransaction[]>(`/api/admin/users/${user.id}/transactions`)
      setUserTxns(data)
    } finally {
      setTxnsLoading(false)
    }
  }

  const [pendingRole, setPendingRole] = useState<{ user: Profile; role: UserRole } | null>(null)

  const handleRoleChange = async (userId: string, newRole: UserRole) => {
    try {
      await apiFetch(`/api/admin/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: newRole }),
      })
      if (selectedUser?.id === userId) {
        setSelectedUser((prev) => prev ? { ...prev, role: newRole } : prev)
      }
      // Refetch rather than patching locally: the row may no longer belong to the
      // active role filter, and the pill counts changed.
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Role update failed')
    }
  }

  // Deletes the user's records, profile, avatar and Firebase sign-in through the
  // gateway (DELETE /api/admin/users/:id), which enforces the same rules as
  // canAdminDeleteUser.
  const handleDelete = async (user: Profile) => {
    setIsDeleting(true)
    setDeleteError(null)
    try {
      const result = await apiFetch<DeleteAccountResult>(`/api/admin/users/${user.id}`, { method: 'DELETE' })
      const notice = adminDeleteNotice(user.full_name, result)
      if (notice.kind === 'warning') toast.warning(notice.message)
      else toast.success(notice.message)
      if (selectedUser?.id === user.id) setSelectedUser(null)
      setPendingDelete(null)
      await load()
    } catch (err) {
      // Keep the dialog open so a retry doesn't mean typing the username again.
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete user.')
    } finally {
      setIsDeleting(false)
    }
  }

  // The last step of the delete dialog: type their username (email if they have none).
  const deleteConfirmTarget = pendingDelete ? deletionConfirmTarget(pendingDelete) : null


  return (
    <div className="p-8 h-full flex flex-col">
      <h1 className="text-md3-headline-sm font-black text-slate-900 mb-1">Users</h1>
      <p className="text-md3-body-md text-slate-500 mb-6">Manage member roles and accounts</p>

      {error && (
        <p className="text-red text-md3-label-md bg-red/5 border border-red/20 rounded-lg px-3 py-2 mb-4">{error}</p>
      )}

      {isLoading ? (
        <p className="text-slate-400 text-md3-body-md">Loading users…</p>
      ) : (
        <>
        <div className="relative mb-4 shrink-0">
          <MagniferOutline color="#94A3B8" width={16} height={16} className="absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            placeholder="Search by name, email, or company…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-4 py-2.5 border border-slate-200 rounded-xl text-md3-body-md focus:outline-none focus:ring-2 focus:ring-blue/30 bg-white"
          />
        </div>
        <div className="flex items-center gap-2 mb-4 overflow-x-auto pb-1 shrink-0">
          {ROLE_FILTERS.map((f) => {
            const active = roleFilter === f
            const label = f === 'all' ? 'All' : (ROLE_DISPLAY_NAMES[f] ?? f)
            const count = roleCounts[f === 'all' ? 'all' : f] ?? 0
            return (
              <button
                key={f}
                type="button"
                onClick={() => { setRoleFilter(f); setPage(1) }}
                className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full text-md3-label-md font-semibold border transition-colors ${
                  active
                    ? 'bg-blue text-white border-blue'
                    : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {label}
                <span className={active ? 'text-white/80' : 'text-slate-400'}>{count}</span>
              </button>
            )
          })}
        </div>
        <div className="flex-1 min-h-0 flex flex-col bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-card">
          <div
            aria-busy={isFetching}
            className={`flex-1 min-h-0 overflow-y-auto transition-opacity ${isFetching ? 'opacity-60' : 'opacity-100'}`}
          >
          <table className="w-full text-md3-body-md">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-slate-100 bg-slate-50">
                <th className="sticky left-0 z-20 bg-slate-50 border-r border-slate-100 text-left px-4 py-3 text-md3-label-md font-bold text-slate-500 uppercase tracking-wider">
                  <button type="button" onClick={() => handleSort('name')} className="flex items-center gap-1 hover:text-slate-700 transition-colors">Name {sortIcon('name')}</button>
                </th>
                <th className="text-left px-4 py-3 text-md3-label-md font-bold text-slate-500 uppercase tracking-wider">
                  <button type="button" onClick={() => handleSort('email')} className="flex items-center gap-1 hover:text-slate-700 transition-colors">Email {sortIcon('email')}</button>
                </th>
                <th className="text-left px-4 py-3 text-md3-label-md font-bold text-slate-500 uppercase tracking-wider">
                  <button type="button" onClick={() => handleSort('role')} className="flex items-center gap-1 hover:text-slate-700 transition-colors">Role {sortIcon('role')}</button>
                </th>
                <th className="text-left px-4 py-3 text-md3-label-md font-bold text-slate-500 uppercase tracking-wider">
                  <button type="button" onClick={() => handleSort('points')} className="flex items-center gap-1 hover:text-slate-700 transition-colors">Points {sortIcon('points')}</button>
                </th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr
                  key={u.id}
                  className="bg-white border-b border-slate-50 hover:bg-slate-50 transition-colors cursor-pointer"
                  onClick={() => void openUser(u)}
                >
                  <td className="sticky left-0 z-[5] bg-inherit border-r border-slate-100 px-4 py-3 font-medium text-slate-900">{u.full_name}</td>
                  <td className="px-4 py-3 text-slate-500">{u.email}</td>
                  <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                    <select
                      value={u.role}
                      disabled={u.role === 'super_admin' && !isSuperAdmin}
                      onChange={(e) => {
                        const role = e.target.value as UserRole
                        if (role !== u.role) setPendingRole({ user: u, role })
                      }}
                      className="text-md3-label-md border border-slate-200 rounded-lg px-2 py-1.5 bg-white focus:outline-none focus:ring-2 focus:ring-blue disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {(assignableRoles.includes(u.role) ? assignableRoles : [u.role, ...assignableRoles]).map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3 text-slate-700 font-semibold">{(u.spendable_points ?? 0).toLocaleString()}</td>
                  <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                    {canAdminDeleteUser(currentUser, u) && (
                      <button
                        onClick={() => setPendingDelete(u)}
                        aria-label={`Delete ${u.full_name}`}
                        title="Delete user"
                        className="p-1.5 rounded-lg hover:bg-red/10 transition-colors"
                      >
                        <TrashBinTrashOutline color="#94A3B8" width={16} height={16} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {users.length === 0 && (
            <p className="text-center py-10 text-slate-400 text-md3-body-md">
              {search.trim()
                ? `No users match "${search.trim()}".`
                : roleFilter !== 'all'
                  ? `No ${ROLE_DISPLAY_NAMES[roleFilter] ?? roleFilter} users found.`
                  : 'No users found.'}
            </p>
          )}
          </div>
          <Pagination controller={pagination} itemLabel="user" className="border-t border-slate-100 shrink-0" />
        </div>
        </>
      )}

      {/* Slide-over panel */}
      <AnimatePresence>
        {selectedUser && (
          <>
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedUser(null)}
              className="fixed inset-0 bg-black/20 z-40"
            />

            {/* Panel */}
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 300 }}
              className="fixed right-0 top-0 h-full w-96 bg-white shadow-2xl z-50 overflow-y-auto"
            >
              {/* Header */}
              <div className="bg-slate-50 border-b border-slate-100 p-5 relative">
                <button
                  onClick={() => setSelectedUser(null)}
                  className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:bg-slate-200 hover:text-slate-700 transition-colors"
                >
                  <CloseCircleLineDuotone className="w-4 h-4" color="#EF4444" />
                </button>

                <div className="flex items-center gap-4 pr-8">
                  <div className="w-14 h-14 rounded-full bg-blue text-white flex items-center justify-center text-md3-title-lg font-bold flex-shrink-0">
                    {getUserInitials(selectedUser.full_name)}
                  </div>
                  <div className="min-w-0">
                    <p className="text-md3-title-lg font-black text-slate-900 truncate">{selectedUser.full_name}</p>
                    <span className={`inline-block mt-1 text-md3-label-md font-semibold px-2.5 py-0.5 rounded-full ${getRolePillClass(selectedUser.role ?? 'member')}`}>
                      {selectedUser.role ?? 'member'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Info section */}
              <div className="p-5 space-y-3">
                <div className="flex items-center gap-3">
                  <LetterOutline className="w-4 h-4 flex-shrink-0" color="#94A3B8" />
                  <span className="text-md3-body-md text-slate-700 truncate">{selectedUser.email}</span>
                </div>
                <div className="flex items-center gap-3">
                  <CaseOutline className="w-4 h-4 flex-shrink-0" color="#94A3B8" />
                  <span className="text-md3-body-md text-slate-700">
                    {selectedUser.school_or_company ?? '—'}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <CalendarOutline className="w-4 h-4 flex-shrink-0" color="#94A3B8" />
                  <span className="text-md3-body-md text-slate-700">
                    {selectedUser.created_at
                      ? new Date(selectedUser.created_at).toLocaleDateString('en-PH', {
                          month: 'long',
                          day: 'numeric',
                          year: 'numeric',
                        })
                      : '—'}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <StarOutline className="w-4 h-4 flex-shrink-0" color="#F8C630" />
                  <span className="text-md3-body-md font-bold text-gold">
                    {(selectedUser.spendable_points ?? 0).toLocaleString()} pts
                  </span>
                </div>
              </div>

              {/* Points History */}
              <div className="px-5 pb-5">
                <p className="text-md3-label-md font-bold uppercase tracking-wide text-slate-400 mb-3">
                  Points History
                </p>
                {txnsLoading ? (
                  <p className="text-md3-label-md text-slate-400">Loading…</p>
                ) : userTxns.length > 0 ? (
                  <div>
                    {userTxns.map((tx) => {
                      const isPositive = tx.amount > 0
                      const dateStr = tx.created_at
                        ? new Date(tx.created_at).toLocaleDateString('en-PH', {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          })
                        : ''
                      return (
                        <div key={tx.id} className="flex items-start justify-between py-2.5 border-b border-slate-50 last:border-0">
                          <div className="min-w-0 mr-3">
                            <p className="text-md3-body-md font-medium text-slate-700 truncate">{tx.description}</p>
                            <p className="text-md3-label-md text-slate-400 mt-0.5">{dateStr}</p>
                          </div>
                          <p className={`text-md3-body-md font-bold flex-shrink-0 ${isPositive ? 'text-green' : 'text-red'}`}>
                            {isPositive ? '+' : ''}{tx.amount.toLocaleString()}
                          </p>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <p className="text-md3-label-md text-slate-400">No transactions yet.</p>
                )}
              </div>

              {/* Actions */}
              <div className="px-5 pb-6 space-y-2 border-t border-slate-100 pt-5">
                <p className="text-md3-label-md font-bold uppercase tracking-wide text-slate-400 mb-3">
                  Actions
                </p>

                <div>
                  <label className="text-md3-label-md text-slate-500 mb-1 block">Change Role</label>
                  <select
                    value={selectedUser.role ?? 'member'}
                    disabled={selectedUser.role === 'super_admin' && !isSuperAdmin}
                    onChange={(e) => {
                      const role = e.target.value as UserRole
                      if (role !== (selectedUser.role ?? 'member')) setPendingRole({ user: selectedUser, role })
                    }}
                    className="w-full text-md3-body-md border border-slate-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {(assignableRoles.includes(selectedUser.role ?? 'member')
                      ? assignableRoles
                      : [selectedUser.role ?? 'member', ...assignableRoles]
                    ).map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>

                {canAdminDeleteUser(currentUser, selectedUser) && (
                  <button
                    onClick={() => setPendingDelete(selectedUser)}
                    className="w-full mt-2 px-4 py-2.5 rounded-xl text-md3-body-md font-semibold bg-red/10 text-red hover:bg-red hover:text-white transition-colors"
                  >
                    Delete User
                  </button>
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {pendingRole && (
        <ConfirmDialog
          title="Change this user's role?"
          message={`${pendingRole.user.full_name} will be set to ${ROLE_DISPLAY_NAMES[pendingRole.role] ?? pendingRole.role}. This changes their access immediately.`}
          confirmLabel="Change Role"
          tone="primary"
          onConfirm={() => { void handleRoleChange(pendingRole.user.id, pendingRole.role); setPendingRole(null) }}
          onCancel={() => setPendingRole(null)}
        />
      )}

      {pendingDelete && deleteConfirmTarget && (
        <ConfirmDialog
          key={pendingDelete.id}
          title={`Delete ${pendingDelete.full_name}'s account?`}
          message="This is permanent and can't be undone. Events, posts and announcements they created will stay, without their name. This will delete:"
          details={[
            'Their sign-in, so they can no longer log in',
            'All their points and points history',
            'Their event registrations and tickets',
            'Their reward claims and profile',
          ]}
          confirmLabel="Delete Account"
          loadingLabel="Deleting…"
          tone="danger"
          loading={isDeleting}
          acknowledgement="I understand this can't be undone"
          typeToConfirm={deleteConfirmTarget.value}
          typeToConfirmLabel={`To confirm, type their ${deleteConfirmTarget.field}`}
          error={deleteError}
          onConfirm={() => void handleDelete(pendingDelete)}
          onCancel={() => { setPendingDelete(null); setDeleteError(null) }}
        />
      )}
    </div>
  )
}
