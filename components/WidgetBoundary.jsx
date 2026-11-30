'use client';
import { Component } from 'react';
import { classifyError } from '@/lib/ops/classify-error';
import { recordClientError } from '@/lib/ops/client-errors';

/** 위젯 하나가 실패해도 나머지 화면은 두고, 그 자리에서 원인과 [다시 시도]를 보여준다. */
export class WidgetBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null, attempt: 0 };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    recordClientError(error, `widget:${this.props.name || 'unknown'}`);
  }

  render() {
    const { error, attempt } = this.state;
    if (!error) {
      // 다시 시도하면 위젯을 새로 만든다
      return (
        <div key={attempt} style={{ display: 'contents' }}>
          {this.props.children}
        </div>
      );
    }
    const info = classifyError(error);
    return (
      <div className="card" role="alert" style={{ padding: 16, marginBottom: 12 }}>
        <div style={{ fontWeight: 700, fontSize: 13 }}>
          이 항목을 표시하지 못했습니다 — {info.title}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-3)', margin: '4px 0 10px' }}>
          {info.action}
        </div>
        <button
          type="button"
          className="btn"
          onClick={() => this.setState({ error: null, attempt: attempt + 1 })}
        >
          다시 시도
        </button>
      </div>
    );
  }
}
