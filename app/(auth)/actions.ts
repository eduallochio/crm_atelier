'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

export async function login(formData: FormData) {
  const supabase = await createClient()
  const email = formData.get('email') as string

  const { error } = await supabase.auth.signInWithPassword({
    email,
    password: formData.get('password') as string,
  })

  if (error) {
    // Conta criada via "Entrar com Google" não tem senha própria — tentar
    // logar com email/senha sempre falha, e a pessoa não entende por quê
    // (confirmado em caso real: tentava de novo achando que esqueceu a
    // senha, batia em "email já cadastrado" ao tentar se cadastrar de
    // novo). Só avisa quando o provider confirmado é exclusivamente
    // Google — não revela se o email existe nos demais casos, pra não
    // abrir um vetor de enumeração de contas.
    try {
      const { db } = await import('@/lib/db')
      const { sql } = await import('drizzle-orm')
      const [row] = await db.execute<{ providers: unknown }>(
        sql`SELECT raw_app_meta_data->'providers' AS providers FROM auth.users WHERE email = ${email} LIMIT 1`
      )
      // postgres.js desserializa jsonb como array nativo, mas trata como
      // string também caso o driver não converta nesse caminho de query raw
      const rawProviders = row?.providers
      const providers: string[] = Array.isArray(rawProviders)
        ? rawProviders
        : typeof rawProviders === 'string'
          ? (() => { try { return JSON.parse(rawProviders) } catch { return [] } })()
          : []
      if (providers.length > 0 && providers.every((p) => p !== 'email')) {
        return { error: 'Esta conta usa login com Google. Clique em "Entrar com Google" abaixo.' }
      }
    } catch {
      // Falha na checagem não deve impedir a mensagem de erro padrão
    }
    return { error: 'Email ou senha incorretos.' }
  }

  revalidatePath('/', 'layout')
  redirect('/dashboard')
}

export async function signup(formData: FormData) {
  // Verifica se cadastros estão habilitados
  try {
    const { db } = await import('@/lib/db')
    const { adminSystemSettings } = await import('@/lib/db/schema')
    const { eq } = await import('drizzle-orm')
    const [row] = await db
      .select({ value: adminSystemSettings.value })
      .from(adminSystemSettings)
      .where(eq(adminSystemSettings.key, 'enable_signup'))
      .limit(1)
    if (row && row.value === 'false') {
      return { error: 'Novos cadastros estão temporariamente desabilitados.' }
    }
  } catch {
    // Falha silenciosa — não bloqueia o cadastro se a consulta falhar
  }

  const supabase = await createClient()

  const email      = formData.get('email')       as string
  const password   = formData.get('password')    as string
  const fullName   = formData.get('fullName')    as string
  const atelierName = formData.get('atelierName') as string | null
  const document   = formData.get('document')    as string | null
  const phone      = formData.get('phone')       as string | null
  const city       = formData.get('city')        as string | null
  const state      = formData.get('state')       as string | null

  if (!phone || phone.replace(/\D/g, '').length < 10) {
    return { error: 'Telefone é obrigatório.' }
  }

  const { data: signUpData, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        full_name:    fullName,
        atelier_name: atelierName?.trim() || fullName,
        document:     document  || null,
        phone:        phone     || null,
        city:         city      || null,
        state:        state     || null,
      },
    },
  })

  if (error) {
    if (error.message.includes('already registered')) {
      return { error: 'Este email já está cadastrado.' }
    }
    return { error: 'Erro ao criar sua conta. Tente novamente.' }
  }

  const userId = signUpData.user?.id

  // Notificação Telegram — nova organização cadastrada (roda primeiro: não depende do pool do Drizzle)
  try {
    const { notificarTelegram } = await import('@/lib/telegram')
    const nomeAtelier = (formData.get('atelierName') as string | null)?.trim() || fullName
    const cidade = formData.get('city') as string | null
    const estado = formData.get('state') as string | null
    const localizacao = cidade ? `${cidade}${estado ? '/' + estado : ''}` : null
    const primeiroNome = fullName.trim().split(/\s+/)[0] || fullName

    const digitsPhone = (phone ?? '').replace(/\D/g, '')
    let telefoneFormatado = phone ?? ''
    if (digitsPhone.length === 11) {
      telefoneFormatado = `(${digitsPhone.slice(0, 2)}) ${digitsPhone.slice(2, 7)}-${digitsPhone.slice(7)}`
    } else if (digitsPhone.length === 10) {
      telefoneFormatado = `(${digitsPhone.slice(0, 2)}) ${digitsPhone.slice(2, 6)}-${digitsPhone.slice(6)}`
    }

    const horaBrasilia = Number(
      new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hour12: false, timeZone: 'America/Sao_Paulo' }).format(new Date())
    )
    const saudacao = horaBrasilia < 12 ? 'bom dia' : horaBrasilia < 18 ? 'boa tarde' : 'boa noite'

    const mensagemWhatsApp = `Olá ${primeiroNome}, ${saudacao}! Aqui é o Eduardo, criador do Meu Atelier Sistema.\n\nVi que você criou sua conta recentemente e queria te dar boas-vindas oficialmente! 🧵✨\n\nConseguiu dar uma olhada nas ferramentas? Se tiver qualquer dúvida sobre como cadastrar seus primeiros clientes ou organizar o ateliê, estou à disposição para ajudar!`

    const linkWhatsApp = digitsPhone.length >= 10
      ? `https://wa.me/55${digitsPhone}?text=${encodeURIComponent(mensagemWhatsApp)}`
      : null

    await notificarTelegram(
      `🆕 <b>Nova organização cadastrada</b>\n👤 ${fullName}\n📧 ${email}\n📱 ${telefoneFormatado || '—'}\n🏪 ${nomeAtelier}${localizacao ? `\n📍 ${localizacao}` : ''}\n\n<b>Mensagem para WhatsApp:</b>\n<code>${mensagemWhatsApp}</code>${linkWhatsApp ? `\n\n<a href="${linkWhatsApp}">Abrir conversa no WhatsApp</a>` : ''}`
    )
  } catch { /* não bloqueia o cadastro */ }

  // Email de confirmação via Resend (substituindo o email padrão do Supabase)
  try {
    const { createClient: createServiceClient } = await import('@supabase/supabase-js')
    const adminSupabase = createServiceClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    )
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'
    const { data: linkData } = await adminSupabase.auth.admin.generateLink({
      type: 'magiclink',
      email,
      options: { redirectTo: `${siteUrl}/dashboard` },
    })
    if (linkData?.properties?.action_link) {
      const { sendConfirmarEmail } = await import('@/lib/email')
      await sendConfirmarEmail(email, linkData.properties.action_link)
    }
  } catch (err) { console.error('[signup] erro email confirmação:', err) }

  // Email de boas-vindas — disparo assíncrono, não bloqueia o redirect
  try {
    const { sendBoasVindas } = await import('@/lib/email')
    await sendBoasVindas(email, fullName)
  } catch (err) { console.error('[signup] erro email boas-vindas:', err) }

  // Atualiza a organização com os dados extras usando o service role
  // (funciona mesmo com confirmação de email pendente) — roda depois das notificações
  // porque usa o pool do Drizzle e pode demorar esperando o trigger handle_new_user
  if (userId && (atelierName || document || phone || city || state)) {
    try {
      const { db } = await import('@/lib/db')
      const { organizations, profiles } = await import('@/lib/db/schema')
      const { eq } = await import('drizzle-orm')

      // Aguarda até 1.2s o trigger handle_new_user criar o profile
      let orgId: string | null = null
      for (let i = 0; i < 4; i++) {
        const [profile] = await db
          .select({ organizationId: profiles.organizationId })
          .from(profiles)
          .where(eq(profiles.id, userId))
          .limit(1)
        if (profile?.organizationId) { orgId = profile.organizationId; break }
        await new Promise(r => setTimeout(r, 300))
      }

      if (orgId) {
        await db
          .update(organizations)
          .set({
            name:      atelierName?.trim() || fullName,
            cnpj:      document || null,
            phone:     phone    || null,
            city:      city     || null,
            state:     state    || null,
            updatedAt: new Date(),
          })
          .where(eq(organizations.id, orgId))
      }
    } catch {
      // Não bloqueia o cadastro se a atualização falhar
    }
  }

  // Grava evento de conversão antes do redirect (Server Action — cliente não executa mais após redirect)
  try {
    const { db: dbInst } = await import('@/lib/db')
    const { pageEvents } = await import('@/lib/db/schema')
    await dbInst.insert(pageEvents).values({
      page:  '/cadastro',
      event: 'signup_completed',
      data:  { source: 'server_action' },
    })
  } catch { /* não bloqueia o cadastro */ }

  revalidatePath('/', 'layout')
  redirect('/dashboard')
}

export async function logout() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  revalidatePath('/', 'layout')
  redirect('/login')
}

/**
 * Completa o telefone da organização quando ela não veio preenchido —
 * caso do login/cadastro via Google, que não passa pela validação de
 * telefone obrigatório do signup() tradicional (o Google não fornece esse
 * dado, e o trigger handle_new_user cria a organização sem ele).
 */
export async function completarPerfil(formData: FormData) {
  const phone = formData.get('phone') as string | null

  if (!phone || phone.replace(/\D/g, '').length < 10) {
    return { error: 'Telefone é obrigatório.' }
  }

  const { requireAuth } = await import('@/lib/auth/session')
  const user = await requireAuth()

  const { db } = await import('@/lib/db')
  const { organizations } = await import('@/lib/db/schema')
  const { eq } = await import('drizzle-orm')

  const updated = await db
    .update(organizations)
    .set({ phone: phone.replace(/\D/g, ''), updatedAt: new Date() })
    .where(eq(organizations.id, user.organizationId))
    .returning({ id: organizations.id })

  if (updated.length === 0) {
    return { error: 'Não foi possível salvar o telefone. Tente novamente.' }
  }

  revalidatePath('/', 'layout')
  redirect('/dashboard')
}

export async function forgotPassword(formData: FormData) {
  const email = formData.get('email') as string

  if (!email) return { error: 'Informe seu e-mail.' }

  // Diagnóstico temporário: dois usuários relataram "Erro ao enviar e-mail"
  // mesmo com generateLink confirmado 200 nos logs do Supabase Auth, e nada
  // chegando em admin_error_logs nem no Resend — suspeita de exceção
  // acontecendo antes do catch conseguir logar. console.error aparece nos
  // runtime logs da Vercel independente do banco.
  console.error('[forgotPassword] início', { email })

  try {
    const { createClient: createServiceClient } = await import('@supabase/supabase-js')
    const adminSupabase = createServiceClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    )
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'
    const redirectTo = `${siteUrl}/redefinir-senha`
    console.error('[forgotPassword] redirectTo usado', { siteUrl, redirectTo })
    const { data: linkData, error } = await adminSupabase.auth.admin.generateLink({
      type: 'recovery',
      email,
      options: { redirectTo },
    })
    console.error('[forgotPassword] generateLink retornou', {
      hasError: !!error,
      errorMessage: error?.message,
      hasActionLink: !!linkData?.properties?.action_link,
    })
    if (error) {
      const { logServerError } = await import('@/lib/log-error')
      await logServerError('forgotPassword:generateLink', error, { email }).catch((e) =>
        console.error('[forgotPassword] logServerError falhou (generateLink)', e)
      )
      return { error: 'Erro ao enviar e-mail. Tente novamente.' }
    }
    if (linkData?.properties?.action_link) {
      const { sendRedefinirSenha } = await import('@/lib/email')
      await sendRedefinirSenha(email, linkData.properties.action_link)
      console.error('[forgotPassword] sendRedefinirSenha concluído sem lançar')
    }
  } catch (err) {
    console.error('[forgotPassword] catch acionado', err)
    const { logServerError } = await import('@/lib/log-error')
    await logServerError('forgotPassword:sendEmail', err, { email }).catch((e) =>
      console.error('[forgotPassword] logServerError falhou (sendEmail)', e)
    )
    return { error: 'Erro ao enviar e-mail. Tente novamente.' }
  }

  return { success: true }
}

export async function resetPassword(formData: FormData) {
  const supabase = await createClient()
  const password = formData.get('password') as string
  const confirm = formData.get('confirmPassword') as string

  if (!password || password.length < 6)
    return { error: 'A senha deve ter no mínimo 6 caracteres.' }
  if (password !== confirm)
    return { error: 'As senhas não coincidem.' }

  const { error } = await supabase.auth.updateUser({ password })

  if (error) return { error: 'Erro ao redefinir senha. O link pode ter expirado.' }

  revalidatePath('/', 'layout')
  redirect('/dashboard')
}

export async function resendConfirmation(formData: FormData) {
  const email = formData.get('email') as string

  if (!email) return { error: 'Informe seu e-mail.' }

  try {
    const { createClient: createServiceClient } = await import('@supabase/supabase-js')
    const adminSupabase = createServiceClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    )
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'
    const { data: linkData, error } = await adminSupabase.auth.admin.generateLink({
      type: 'magiclink',
      email,
      options: { redirectTo: `${siteUrl}/dashboard` },
    })
    if (error) return { error: 'Erro ao reenviar e-mail. Tente novamente.' }
    if (linkData?.properties?.action_link) {
      const { sendConfirmarEmail } = await import('@/lib/email')
      await sendConfirmarEmail(email, linkData.properties.action_link)
    }
  } catch {
    return { error: 'Erro ao reenviar e-mail. Tente novamente.' }
  }

  return { success: true }
}
