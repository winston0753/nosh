/** If the map cannot load or draw, the rest of the screen carries on without it. */

import { Component, type ReactNode } from 'react';

export default class MapGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    console.warn('Nosh: the map could not be drawn.');
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
