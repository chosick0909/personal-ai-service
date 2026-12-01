import { safeGetStorageItem, safeSetStorageItem } from './safeStorage'

// 이름·전화번호: this browser remembers a member who has answered, so the check is not repeated on every visit.
// The server holds the answer itself; a browser that has forgotten simply checks again.
const key = userId => `hookai:member-profile:${userId}`
export const memberProfileKnown = userId => Boolean(userId) && safeGetStorageItem(key(userId)) === '1'
export const rememberMemberProfile = userId => { if (userId) safeSetStorageItem(key(userId), '1') }
