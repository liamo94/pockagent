/**
 * macOS wouldn't let pockagent control another app (Automation): its message says where to allow
 * it.
 */
export class NotAllowed extends Error {}
