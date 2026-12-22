import type { StoredFileProps } from '../entities'

export const inOrganization = (file: StoredFileProps, organizationId?: string): boolean => String(file.organizationId ?? '') === String(organizationId ?? '')

export const isExpired = (file: StoredFileProps, now = new Date()): boolean => Boolean(file.expiresAt) && new Date(file.expiresAt!).getTime() <= now.getTime()
