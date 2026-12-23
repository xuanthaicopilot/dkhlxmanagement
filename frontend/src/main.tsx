import { Component, type ComponentType, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { Host } from './contract.ts'
import './shell.css'
import { cancelConfirmation } from './confirmation.ts'

interface View {
  route: string
  id: string
  host: Host
}

// Vite generates a closed set of imports at build time. Never turn a user-supplied
// hash, token or query string into a URL for import().
const domains = import.meta.glob<{default: ComponentType<View>}>('./g[2-6]/index.tsx')
export async function prepare(group: string) {
  const load = domains['./' + group + '/index.tsx']
  if (!load) throw new Error('Chưa có giao diện cho nhóm này.')
  const { default: Screen } = await load()
  return (node: HTMLElement, props: View) => {
    const root = createRoot(node)
    root.render(
      <Boundary host={props.host}>
        <Screen {...props} />
      </Boundary>,
    )
    node.tabIndex = -1
    node.focus({ preventScroll: true })
    window.scrollTo(0, 0)
    return () => {
      cancelConfirmation()
      root.unmount()
    }
  }
}

class Boundary extends Component<{ host: Host; children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <div className="panel" role="alert">
        Không thể hiển thị màn hình. Nếu vừa gửi dữ liệu, hãy kiểm tra kết quả trước khi gửi lại.{' '}
        <button type="button" onClick={this.props.host.legacy}>
          Mở chế độ dự phòng
        </button>
      </div>
    ) : (
      this.props.children
    )
  }
}
