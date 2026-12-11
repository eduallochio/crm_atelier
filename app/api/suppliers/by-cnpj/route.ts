import { NextResponse } from 'next/server'
import { requireAuth, assertPermission } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { orgSuppliers } from '@/lib/db/schema'
import { eq, and, sql as drizzleSql } from 'drizzle-orm'
import { logServerError } from '@/lib/log-error'

/** GET /api/suppliers/by-cnpj?cnpj=12345678000190 → supplier or null */
export async function GET(request: Request) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    assertPermission(user, 'fornecedores')
    organizationId = user.organizationId
    const { searchParams } = new URL(request.url)
    const cnpj = searchParams.get('cnpj')?.replace(/\D/g, '') // strip punctuation

    if (!cnpj) {
      return NextResponse.json(null)
    }

    const [row] = await db
      .select()
      .from(orgSuppliers)
      .where(
        and(
          eq(orgSuppliers.organizationId, user.organizationId),
          eq(orgSuppliers.ativo, true),
          drizzleSql`regexp_replace(${orgSuppliers.cnpj}, '[^0-9]', '', 'g') = ${cnpj}`
        )
      )
      .limit(1)

    return NextResponse.json(row ?? null)
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED')
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    if ((error as Error).message === 'FORBIDDEN')
      return NextResponse.json({ error: 'Acesso negado' }, { status: 403 })
    logServerError('[GET /api/suppliers/by-cnpj]', error, undefined, organizationId); console.error('[GET /api/suppliers/by-cnpj]', error)
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 })
  }
}
