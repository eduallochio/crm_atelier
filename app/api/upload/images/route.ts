import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/session'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { logServerError } from '@/lib/log-error'
import { validateImageUpload } from '@/lib/utils/validate-upload'

function getStorageClient() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
}

export async function POST(request: Request) {
  let organizationId: string | undefined
  try {
    const user = await requireAuth()
    organizationId = user.organizationId

    const formData = await request.formData()
    const file = formData.get('file') as File | null

    if (!file) {
      return NextResponse.json({ error: 'Nenhum arquivo enviado' }, { status: 400 })
    }

    const validation = await validateImageUpload(file, 10)
    if (!validation.ok) {
      return NextResponse.json({ error: validation.error }, { status: 400 })
    }
    const { ext, mime } = validation
    const random = Math.random().toString(36).slice(2, 8)
    const path = `orders/${user.organizationId}/${Date.now()}-${random}.${ext}`

    const supabase = getStorageClient()

    const { error } = await supabase.storage
      .from('org-assets')
      .upload(path, file, {
        // Usa o mime verificado por magic bytes, não o Content-Type declarado
        // pelo cliente — esse é facilmente forjável e seria servido de volta
        // como header Content-Type real do objeto público
        contentType: mime,
        upsert: false,
      })

    if (error) {
      logServerError('[upload/images] Storage error:', error, undefined, organizationId); console.error('[upload/images] Storage error:', error)
      return NextResponse.json({ error: 'Erro ao salvar arquivo' }, { status: 500 })
    }

    const { data: { publicUrl } } = supabase.storage
      .from('org-assets')
      .getPublicUrl(path)

    return NextResponse.json({ url: publicUrl }, { status: 201 })
  } catch (error) {
    if ((error as Error).message === 'UNAUTHORIZED') {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 })
    }
    if ((error as Error).message === 'SUSPENDED') {
      return NextResponse.json({ error: 'Conta suspensa' }, { status: 403 })
    }
    logServerError('[POST /api/upload/images]', error, undefined, organizationId); console.error('[POST /api/upload/images]', error)
    return NextResponse.json({ error: 'Erro ao fazer upload' }, { status: 500 })
  }
}
