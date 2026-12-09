import type { ApiGroups } from '@shared/api'
import { recoveryCode } from '@core/storage/recovery-code'
import type { AppContext } from '../app-context'

export const privacyApi = ({
  databaseKey,
  replaceDatabaseKey,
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
    await replaceDatabaseKey()
    // It's shown as it's made, which counts, as with the first one.
    state.setRecoveryCodeSaved(true)
    return recoveryCode(databaseKey())
  },
})
