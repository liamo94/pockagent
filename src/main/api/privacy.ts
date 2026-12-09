import type { ApiGroups } from '@shared/api'
import { recoveryCode } from '@core/storage/recovery-code'
import type { AppContext } from '../app-context'

export const privacyApi = ({ databaseKey, state, clipboard }: AppContext): ApiGroups['privacy'] => ({
  recoveryCode: async () => {
    state.setRecoveryCodeSaved(true)
    return recoveryCode(databaseKey)
  },
  copyRecoveryCode: async () => {
    await clipboard.writeSecret(recoveryCode(databaseKey))
    state.setRecoveryCodeSaved(true)
  },
  recoveryCodeSaved: async () => state.recoveryCodeSaved(),
})
