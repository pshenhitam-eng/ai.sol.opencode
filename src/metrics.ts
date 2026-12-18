// SPDX-License-Identifier: Tom05ivier-commits-1.0
// Copyright (c) 2026 Tomi vier

/** In-process metrics registry with Prometheus text exposition. No external deps. */

type Labels = Record<string, string>;

function labelKey(name: string, labels?: Labels): string {
  if (!labels || Object.keys(labels).length === 0) return name;
  const inner = Object.keys(labels)
    .sort()
    .map((k) => `${k}="${String(labels[k]).replace(/[\\"\n]/g, '_')}"`)
    .join(',');
  return `${name}{${inner}}`;
}

interface Histogram {
  count: number;
  sum: number;
  buckets: number[]; // upper bounds
  counts: number[]; // per-bucket counts + inf handled implicitly
}

const DEFAULT_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];

export class Metrics {
  private counters = new Map<string, number>();
  private gauges = new Map<string, number>();
  private histograms = new Map<string, Histogram>();
  private meta = new Map<string, { type: string; help: string }>();

  describe(name: string, type: 'counter' | 'gauge' | 'histogram', help: string): void {
    this.meta.set(name, { type, help });
  }

  inc(name: string, labels?: Labels, by = 1): void {
    const k = labelKey(name, labels);
    this.counters.set(k, (this.counters.get(k) ?? 0) + by);
  }

  set(name: string, value: number, labels?: Labels): void {
    this.gauges.set(labelKey(name, labels), value);
  }

  observe(name: string, value: number, labels?: Labels, buckets = DEFAULT_BUCKETS): void {
    const k = labelKey(name, labels);
    let h = this.histograms.get(k);
    if (!h) {
      h = { count: 0, sum: 0, buckets: buckets.slice(), counts: new Array(buckets.length).fill(0) };
      this.histograms.set(k, h);
    }
    h.count += 1;
    h.sum += value;
    for (let i = 0; i < h.buckets.length; i++) {
      if (value <= h.buckets[i]!) h.counts[i]! += 1;
    }
  }

  /** Time an async operation and observe seconds. */
  async time<T>(name: string, fn: () => Promise<T>, labels?: Labels): Promise<T> {
    const start = performance.now();
    try {
      return await fn();
    } finally {
      this.observe(name, (performance.now() - start) / 1000, labels);
    }
  }

  snapshot(): Record<string, unknown> {
    return {
      counters: Object.fromEntries(this.counters),
      gauges: Object.fromEntries(this.gauges),
      histograms: Object.fromEntries(
        [...this.histograms].map(([k, h]) => [k, { count: h.count, sum: h.sum, buckets: h.buckets, counts: h.counts }]),
      ),
    };
  }

  renderPrometheus(): string {
    const out: string[] = [];
    const emittedMeta = new Set<string>();
    const emitMeta = (key: string) => {
      const baseName = key.replace(/\{.*$/, '');
      if (emittedMeta.has(baseName)) return;
      emittedMeta.add(baseName);
      const m = this.meta.get(baseName);
      if (m) {
        out.push(`# HELP ${baseName} ${m.help}`);
        out.push(`# TYPE ${baseName} ${m.type}`);
      }
    };
    for (const [k, v] of [...this.counters].sort()) { emitMeta(k); out.push(`${k} ${v}`); }
    for (const [k, v] of [...this.gauges].sort()) { emitMeta(k); out.push(`${k} ${v}`); }
    for (const [k, h] of [...this.histograms].sort()) {
      const baseName = k.replace(/\{.*$/, '');
      const labelInside = k.includes('{') ? k.slice(k.indexOf('{') + 1, -1) + ',' : '';
      emitMeta(k);
      for (let i = 0; i < h.buckets.length; i++) {
        out.push(`${baseName}_bucket{${labelInside}le="${h.buckets[i]}"} ${h.counts[i]}`);
      }
      out.push(`${baseName}_bucket{${labelInside}le="+Inf"} ${h.count}`);
      out.push(`${baseName}_sum${k.includes('{') ? k.slice(k.indexOf('{')) : ''} ${h.sum}`);
      out.push(`${baseName}_count${k.includes('{') ? k.slice(k.indexOf('{')) : ''} ${h.count}`);
    }
    return out.join('\n') + '\n';
  }
}

export const metrics = new Metrics();

metrics.describe('agent_tasks_total', 'counter', 'Tasks processed by status');
metrics.describe('agent_task_duration_seconds', 'histogram', 'Task processing time');
metrics.describe('agent_tool_calls_total', 'counter', 'Tool invocations');
metrics.describe('agent_llm_tokens_total', 'counter', 'LLM tokens consumed');
metrics.describe('agent_llm_requests_total', 'counter', 'LLM requests');
metrics.describe('agent_queue_depth', 'gauge', 'Pending tasks');
