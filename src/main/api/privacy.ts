import type { ApiGroups } from '@shared/api'
import { recoveryCode } from '@core/storage/recovery-code'
import type { AppContext } from '../app-context'

export const privacyApi = ({
  databaseKey,
  replaceDatabaseKey,
  databaseSize,
  state,
  clipboard,
}: AppContext): ApiGroups['privacy'] => ({
  recoveryCode: async () => {
    state.setRecoveryCodeSaved(true)
    return recoveryCode(databaseKey())
  },
  copyRecoveryCode: async () => {
    await clipboard.writeSecret(recoveryCode(databaseKey()))
    state.setRecoveryCodeSaved(true)
  },
  recoveryCodeSaved: async () => state.recoveryCodeSaved(),
  newRecoveryCode: async () => {
    // Not saved until it's shown: if pockagent stops after the chats are on the new key but before
    // you see its code, the next launch keeps that key (finishNewKey) and Settings says to save it.
    const saved = state.recoveryCodeSaved()
    state.setRecoveryCodeSaved(false)
    try {
      await replaceDatabaseKey()
    } catch (error) {
      state.setRecoveryCodeSaved(saved)
      throw error
    }
    // It's shown as it's made, which counts, as with the first one.
    state.setRecoveryCodeSaved(true)
    return recoveryCode(databaseKey())
  },
  chatsSize: async () => databaseSize(),
})
