'use client'

import { useEffect, useState, useCallback, useMemo } from 'react'
import { Search, KeyRound, UserX, UserCheck, Building2, ExternalLink, Check, ChevronsUpDown } from 'lucide-react'
import Link from 'next/link'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { AdminTableSkeleton } from '@/components/admin/admin-skeleton'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Pagination } from '@/components/ui/pagination'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'

interface User {
  id: string
  email: string
  full_name: string | null
  role: string
  is_owner: boolean
  is_master: boolean
  created_at: string
  org_name: string
  org_plan: string
  org_state: string
  org_id: string
  auth_provider: string
}

const PLAN_COLORS: Record<string, string> = {
  free: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
  pro: 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300',
}

export default function AdminUsersPage() {
  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [providerFilter, setProviderFilter] = useState('all')
  const [orgFilter, setOrgFilter] = useState('all')
  const [openOrgCombo, setOpenOrgCombo] = useState(false)
  const [orgSearchValue, setOrgSearchValue] = useState('')
  const [resetDialog, setResetDialog] = useState<{ open: boolean; user: User | null }>({ open: false, user: null })
  const [newPassword, setNewPassword] = useState('')
  const [saving, setSaving] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const fetchUsers = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const res = await fetch('/api/admin/all-users')
      if (!res.ok) throw new Error()
      const data = await res.json()
      setUsers(Array.isArray(data) ? data : [])
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchUsers() }, [fetchUsers])

  const handleAction = async (userId: string, action: string, extra?: Record<string, string>) => {
    setSaving(true)
    try {
      const res = await fetch('/api/admin/all-users', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: userId, action, ...extra }),
      })
      if (!res.ok) { const d = await res.json(); throw new Error(d.error) }
      toast.success(
        action === 'reset_password' ? 'Senha redefinida' :
        action === 'deactivate' ? 'Usuário desativado' : 'Usuário reativado'
      )
      setResetDialog({ open: false, user: null })
      setNewPassword('')
      fetchUsers()
    } catch (e) {
      toast.error((e as Error).message || 'Erro ao executar ação')
    } finally { setSaving(false) }
  }

  // Lista de organizações únicas (id + nome) presente nos usuários carregados,
  // ordenada por nome — alimenta o select de filtro abaixo.
  const organizations = useMemo(() => {
    const map = new Map<string, string>()
    for (const u of users) map.set(u.org_id, u.org_name)
    return Array.from(map, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
  }, [users])

  const filtered = users.filter((u) => {
    const q = search.toLowerCase()
    const matchSearch = u.email.toLowerCase().includes(q) ||
      (u.full_name ?? '').toLowerCase().includes(q) ||
      u.org_name.toLowerCase().includes(q)
    const matchRole = roleFilter === 'all' || u.role === roleFilter
    const matchProvider = providerFilter === 'all' ||
      (providerFilter === 'google' ? u.auth_provider.includes('google') : !u.auth_provider.includes('google'))
    const matchOrg = orgFilter === 'all' || u.org_id === orgFilter
    return matchSearch && matchRole && matchProvider && matchOrg
  })

  // Paginação client-side — volume atual de usuários é pequeno, não
  // justifica mudar a API /api/admin/all-users pra page/limit.
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const paginated = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  // Qualquer mudança de filtro/busca pode tornar a página atual inválida
  // (ex: filtrar e sobrar só 1 página) — sempre volta pra página 1.
  useEffect(() => { setPage(1) }, [search, roleFilter, providerFilter, orgFilter])

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Usuários</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
          Todos os usuários da plataforma — {users.length} no total
        </p>
      </div>

      {error && (
        <div className="flex items-center justify-between bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-lg p-4">
          <p className="text-sm text-red-700 dark:text-red-400">Erro ao carregar usuários. Verifique sua conexão.</p>
          <button onClick={fetchUsers} className="text-sm font-medium text-red-700 dark:text-red-400 underline ml-4">Tentar novamente</button>
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <div className="relative sm:flex-1 sm:min-w-[240px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input placeholder="Buscar por email, nome ou organização..."
            value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
        </div>
        <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}
          className="h-10 w-full px-3 rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white sm:w-auto">
          <option value="all">Todos os papéis</option>
          <option value="owner">Owner</option>
          <option value="admin">Admin</option>
          <option value="member">Member</option>
          <option value="deactivated">Desativados</option>
        </select>
        <select value={providerFilter} onChange={(e) => setProviderFilter(e.target.value)}
          className="h-10 w-full px-3 rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white sm:w-auto">
          <option value="all">Login: todos</option>
          <option value="google">Login: Google</option>
          <option value="email">Login: Email/senha</option>
        </select>
        <Popover open={openOrgCombo} onOpenChange={setOpenOrgCombo}>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              role="combobox"
              aria-expanded={openOrgCombo}
              className="h-10 w-full justify-between font-normal sm:w-[220px]"
            >
              <span className="truncate">
                {orgFilter === 'all' ? 'Todas as organizações' : organizations.find((o) => o.id === orgFilter)?.name}
              </span>
              <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[260px] p-0" align="start">
            <Command shouldFilter={false}>
              <CommandInput
                placeholder="Buscar organização..."
                value={orgSearchValue}
                onValueChange={setOrgSearchValue}
              />
              <CommandList>
                <CommandEmpty>Nenhuma organização encontrada.</CommandEmpty>
                <CommandGroup>
                  <CommandItem
                    value="all"
                    onSelect={() => { setOrgFilter('all'); setOpenOrgCombo(false); setOrgSearchValue('') }}
                  >
                    <Check className={cn('mr-2 h-4 w-4', orgFilter === 'all' ? 'opacity-100' : 'opacity-0')} />
                    Todas as organizações
                  </CommandItem>
                  {organizations
                    .filter((o) => orgSearchValue === '' || o.name.toLowerCase().includes(orgSearchValue.toLowerCase()))
                    .map((o) => (
                      <CommandItem
                        key={o.id}
                        value={o.id}
                        onSelect={() => { setOrgFilter(o.id); setOpenOrgCombo(false); setOrgSearchValue('') }}
                      >
                        <Check className={cn('mr-2 h-4 w-4', orgFilter === o.id ? 'opacity-100' : 'opacity-0')} />
                        {o.name}
                      </CommandItem>
                    ))}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </div>

      <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 overflow-hidden">
        {loading ? (
          <AdminTableSkeleton rows={8} cols={5} />
        ) : (
          <>
            {/* Mobile: cards empilhados — a tabela desktop (5 colunas com
                email/nome de org) força scroll horizontal pesado em telas
                pequenas, mesmo colunas sumárias ficam espremidas */}
            <div className="divide-y divide-gray-50 dark:divide-gray-800/60 md:hidden">
              {paginated.map((user) => (
                <div key={user.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-gray-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                        {user.full_name || '—'}
                        {user.is_master && <span className="text-xs text-purple-500 font-mono">[master]</span>}
                        {user.auth_provider.includes('google') && (
                          <span title="Login via Google" className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400 font-medium">
                            <svg viewBox="0 0 24 24" className="w-2.5 h-2.5" fill="currentColor"><path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"/></svg>
                            Google
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-gray-400 truncate">{user.email}</p>
                    </div>
                    <Badge variant={user.role === 'deactivated' ? 'destructive' : 'outline'} className="shrink-0 text-xs">
                      {user.is_owner ? 'owner' : user.role}
                    </Badge>
                  </div>

                  <div className="mt-2 flex items-center gap-2 text-sm">
                    <span className="min-w-0 truncate text-gray-700 dark:text-gray-300">{user.org_name}</span>
                    <span className={`shrink-0 text-xs px-1.5 py-0.5 rounded font-medium ${PLAN_COLORS[user.org_plan] ?? ''}`}>
                      {user.org_plan}
                    </span>
                    <Link href={`/admin/organizations/${user.org_id}`} className="shrink-0">
                      <ExternalLink className="w-3.5 h-3.5 text-gray-400 hover:text-blue-500" />
                    </Link>
                  </div>

                  <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                    Cadastro: {new Date(user.created_at).toLocaleDateString('pt-BR')}
                  </p>

                  {!user.is_master && (
                    <div className="mt-3 flex items-center gap-1 border-t border-gray-100 pt-3 dark:border-gray-800">
                      <Button size="sm" variant="ghost" title="Redefinir senha"
                        onClick={() => { setResetDialog({ open: true, user }); setNewPassword('') }}>
                        <KeyRound className="w-4 h-4" />
                      </Button>
                      {user.role === 'deactivated' ? (
                        <Button size="sm" variant="ghost" className="text-green-600" title="Reativar"
                          onClick={() => handleAction(user.id, 'reactivate')}>
                          <UserCheck className="w-4 h-4" />
                        </Button>
                      ) : (
                        <Button size="sm" variant="ghost" className="text-red-500" title="Desativar"
                          onClick={() => handleAction(user.id, 'deactivate')}>
                          <UserX className="w-4 h-4" />
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" asChild title="Ver organização">
                        <Link href={`/admin/organizations/${user.org_id}`}>
                          <Building2 className="w-4 h-4" />
                        </Link>
                      </Button>
                    </div>
                  )}
                </div>
              ))}
              {filtered.length === 0 && (
                <p className="py-16 text-center text-gray-400">Nenhum usuário encontrado</p>
              )}
            </div>

            {/* Desktop/tablet: tabela tradicional */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead className="border-b border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/50">
                  <tr>
                    <th className="text-left py-3 px-4 font-medium text-gray-500 dark:text-gray-400">Usuário</th>
                    <th className="text-left py-3 px-4 font-medium text-gray-500 dark:text-gray-400">Organização</th>
                    <th className="text-left py-3 px-4 font-medium text-gray-500 dark:text-gray-400">Papel</th>
                    <th className="text-left py-3 px-4 font-medium text-gray-500 dark:text-gray-400">Cadastro</th>
                    <th className="py-3 px-4" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50 dark:divide-gray-800/60">
                  {paginated.map((user) => (
                    <tr key={user.id} className="hover:bg-gray-50 dark:hover:bg-gray-800/30 transition-colors">
                      <td className="py-3 px-4">
                        <div>
                          <p className="font-medium text-gray-900 dark:text-white flex items-center gap-1.5">
                            {user.full_name || '—'}
                            {user.is_master && <span className="text-xs text-purple-500 font-mono">[master]</span>}
                            {user.auth_provider.includes('google') && (
                              <span title="Login via Google" className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400 font-medium">
                                <svg viewBox="0 0 24 24" className="w-2.5 h-2.5" fill="currentColor"><path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"/></svg>
                                Google
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-gray-400">{user.email}</p>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="text-gray-700 dark:text-gray-300">{user.org_name}</span>
                          <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${PLAN_COLORS[user.org_plan] ?? ''}`}>
                            {user.org_plan}
                          </span>
                          <Link href={`/admin/organizations/${user.org_id}`}>
                            <ExternalLink className="w-3.5 h-3.5 text-gray-400 hover:text-blue-500" />
                          </Link>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <Badge variant={user.role === 'deactivated' ? 'destructive' : 'outline'} className="text-xs">
                          {user.is_owner ? 'owner' : user.role}
                        </Badge>
                      </td>
                      <td className="py-3 px-4 text-gray-500 text-xs">
                        {new Date(user.created_at).toLocaleDateString('pt-BR')}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1 justify-end">
                          {!user.is_master && (
                            <>
                              <Button size="sm" variant="ghost" title="Redefinir senha"
                                onClick={() => { setResetDialog({ open: true, user }); setNewPassword('') }}>
                                <KeyRound className="w-4 h-4" />
                              </Button>
                              {user.role === 'deactivated' ? (
                                <Button size="sm" variant="ghost" className="text-green-600" title="Reativar"
                                  onClick={() => handleAction(user.id, 'reactivate')}>
                                  <UserCheck className="w-4 h-4" />
                                </Button>
                              ) : (
                                <Button size="sm" variant="ghost" className="text-red-500" title="Desativar"
                                  onClick={() => handleAction(user.id, 'deactivate')}>
                                  <UserX className="w-4 h-4" />
                                </Button>
                              )}
                              <Button size="sm" variant="ghost" asChild title="Ver organização">
                                <Link href={`/admin/organizations/${user.org_id}`}>
                                  <Building2 className="w-4 h-4" />
                                </Link>
                              </Button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filtered.length === 0 && (
                    <tr><td colSpan={5} className="py-16 text-center text-gray-400">Nenhum usuário encontrado</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {!loading && (
        <Pagination
          page={currentPage}
          totalPages={totalPages}
          totalItems={filtered.length}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(size) => { setPageSize(size); setPage(1) }}
          itemLabel="usuários"
        />
      )}

      <Dialog open={resetDialog.open} onOpenChange={(o) => !o && setResetDialog({ open: false, user: null })}>
        <DialogContent>
          <DialogHeader><DialogTitle>Redefinir senha</DialogTitle></DialogHeader>
          <div className="space-y-2 py-2">
            <p className="text-sm text-gray-500">{resetDialog.user?.email}</p>
            <Label>Nova senha</Label>
            <Input type="password" placeholder="Mínimo 6 caracteres"
              value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResetDialog({ open: false, user: null })}>Cancelar</Button>
            <Button disabled={saving || newPassword.length < 6}
              onClick={() => handleAction(resetDialog.user!.id, 'reset_password', { new_password: newPassword })}>
              Confirmar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
