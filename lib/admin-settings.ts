import { db } from '@/lib/db'
import { adminSystemSettings } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'

export async function getSupportWhatsapp(): Promise<string | null> {
  try {
    const [row] = await db
      .select({ value: adminSystemSettings.value })
      .from(adminSystemSettings)
      .where(eq(adminSystemSettings.key, 'whatsapp_support_phone'))
      .limit(1)
    return row?.value || null
  } catch {
    return null
  }
}
