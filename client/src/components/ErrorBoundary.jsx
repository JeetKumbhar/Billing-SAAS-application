import { Component } from 'react'
import { ErrorState } from './states.jsx'

export default class ErrorBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return <ErrorState message="This screen could not be shown." onRetry={() => this.setState({ failed: false })} />
  }
}
