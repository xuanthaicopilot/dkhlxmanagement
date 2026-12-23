/** The one application confirmation dialog; it may sit above a native <dialog> form. */
let closeActive: (() => void) | undefined

export const cancelConfirmation = () => closeActive?.()

export function confirmDialog(message: string, signal?: AbortSignal): Promise<boolean> {
  if (closeActive || signal?.aborted || document.querySelector('#business-confirmation[open]')) return Promise.resolve(false)
  return new Promise(resolve => {
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
    const dialog = document.createElement('dialog')
    dialog.className = 'dk-confirm-dialog'
    dialog.setAttribute('aria-labelledby', 'dk-confirm-title')
    dialog.setAttribute('aria-describedby', 'dk-confirm-message')
    const title = document.createElement('h2')
    title.id = 'dk-confirm-title'
    title.textContent = 'Xác nhận thao tác'
    const description = document.createElement('p')
    description.id = 'dk-confirm-message'
    description.textContent = message
    const controls = document.createElement('div')
    controls.className = 'dk-confirm-controls'
    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.textContent = 'Hủy'
    cancel.autofocus = true
    const proceed = document.createElement('button')
    proceed.type = 'button'
    proceed.className = 'primary'
    proceed.textContent = 'Xác nhận'
    let finished = false
    function finish(accepted: boolean) {
      if (finished) return
      finished = true
      closeActive = undefined
      signal?.removeEventListener('abort', abort)
      if (dialog.open) dialog.close()
      dialog.remove()
      if (origin?.isConnected && !signal?.aborted) origin.focus({ preventScroll: true })
      resolve(accepted && !signal?.aborted && origin?.isConnected !== false)
    }
    const abort = () => finish(false)
    closeActive = abort
    signal?.addEventListener('abort', abort, { once: true })
    dialog.addEventListener('cancel', e => { e.preventDefault(); abort() })
    dialog.addEventListener('close', abort)
    cancel.addEventListener('click', abort)
    proceed.addEventListener('click', () => finish(true))
    controls.append(cancel, proceed)
    dialog.append(title, description, controls)
    document.body.append(dialog)
    try {
      dialog.showModal()
      cancel.focus({ preventScroll: true })
    } catch {
      abort()
    }
  })
}
