import { useEffect, useMemo, useRef, useState } from 'react';
import { applyAffine, placementMatrix, simplify } from '@/nesting/geometry';
import { listNestEngines } from '@/nesting/registry';
import { startNesting, type NestRun } from '@/nesting/runner';
import {
  loadNestSettings,
  nestOptions,
  saveNestSettings,
  type NestSettings,
} from '@/nesting/settings';
import type { Corner, NestPart, NestResult, NestSheet, Side } from '@/nesting/types';
import { Modal, NumberField, SegControl, useUnits, useWorkspace } from '../common';

const CORNER_LABEL: Record<Corner, string> = {
  topLeft: 'Top left',
  topRight: 'Top right',
  bottomLeft: 'Bottom left',
  bottomRight: 'Bottom right',
};

const SIDE_LABEL: Record<Side, string> = {
  top: 'Top',
  bottom: 'Bottom',
  left: 'Left',
  right: 'Right',
};

const ROTATION_STEPS = [0, 90, 45, 30, 15, 10];

interface RunState {
  parts: NestPart[];
  sheet: NestSheet;
  result: NestResult | null;
  evaluations: number;
  running: boolean;
}

/**
 * Nesting (auto-arrange): pack the selected parts on a board so the offcut is
 * as large and as reusable as possible. The search runs in Web Workers and
 * the best layout so far is previewed live; nothing moves until Apply.
 */
export function NestingDialog({ onClose }: { onClose: () => void }) {
  const ws = useWorkspace();
  const units = useUnits();
  const [settings, setSettings] = useState<NestSettings>(() => loadNestSettings());
  const [run, setRun] = useState<RunState | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const runRef = useRef<NestRun | null>(null);
  const engines = useMemo(() => listNestEngines(), []);

  const update = (patch: Partial<NestSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveNestSettings(next);
    // A finished layout no longer matches the new settings.
    if (!run?.running) setRun(null);
  };

  useEffect(() => () => runRef.current?.stop(), []);

  const start = () => {
    if (!ws) return;
    const { parts, skipped } = ws.collectNestParts(settings.selectionOnly, {
      keepTextUnmirrored: settings.keepTextUnmirrored,
    });
    if (parts.length === 0) {
      setMessage(
        settings.selectionOnly
          ? 'Select the parts to nest first, or choose “All objects”.'
          : 'There is nothing to nest on the canvas.',
      );
      return;
    }
    setMessage(skipped > 0 ? `${skipped} object(s) without geometry were left out.` : null);
    const sheet: NestSheet = {
      x: settings.sheetX,
      y: settings.sheetY,
      width: settings.sheetWidth,
      height: settings.sheetHeight,
    };
    setRun({ parts, sheet, result: null, evaluations: 0, running: true });
    const handle = startNesting({
      engine: settings.engine,
      parts,
      sheet,
      options: nestOptions(settings),
      onProgress: ({ best, evaluations }) =>
        setRun((r) => (r ? { ...r, result: best, evaluations } : r)),
    });
    runRef.current = handle;
    void handle.done.then((best) => {
      if (runRef.current !== handle) return;
      runRef.current = null;
      setRun((r) => (r ? { ...r, result: best ?? r.result, running: false } : r));
    });
  };

  const stop = () => runRef.current?.stop();

  const apply = () => {
    if (!ws || !run?.result) return;
    ws.applyNestResult(run.result, run.sheet);
    onClose();
  };

  const close = () => {
    runRef.current?.stop();
    onClose();
  };

  const result = run?.result ?? null;
  const running = run?.running ?? false;
  const numberRow = (label: string, key: keyof NestSettings, title?: string) => (
    <div className="field-row" title={title}>
      <span className="field-label nest-label">{label}</span>
      <NumberField
        value={settings[key] as number}
        onChange={(v) => update({ [key]: Math.max(0, v) } as Partial<NestSettings>)}
        units={units}
      />
      <span className="hint">{units}</span>
    </div>
  );

  return (
    <Modal
      title="Nesting"
      onClose={close}
      width={720}
      footer={
        <>
          <button className="btn" onClick={close}>
            {result && !running ? 'Cancel' : 'Close'}
          </button>
          {running ? (
            <button className="btn" onClick={stop} title="Stop the search and keep the best layout">
              Stop
            </button>
          ) : (
            <button className="btn" onClick={start} disabled={!ws}>
              {result ? 'Restart' : 'Start'}
            </button>
          )}
          <button
            className="btn primary"
            onClick={apply}
            disabled={!result || result.placements.length === 0}
            title="Move the parts to this layout (one undo step)"
          >
            Apply
          </button>
        </>
      }
    >
      <div className="nest-layout">
        <div className="nest-settings">
          <h4 className="nest-heading">Sheet</h4>
          <div className="field-row">
            <span className="field-label nest-label">Size</span>
            <NumberField value={settings.sheetWidth} onChange={(v) => update({ sheetWidth: Math.max(1, v) })} units={units} />
            <span className="hint">×</span>
            <NumberField value={settings.sheetHeight} onChange={(v) => update({ sheetHeight: Math.max(1, v) })} units={units} />
            <span className="hint">{units}</span>
          </div>
          <div className="field-row" title="Position of the sheet's top-left corner on the bed">
            <span className="field-label nest-label">Position</span>
            <NumberField value={settings.sheetX} onChange={(v) => update({ sheetX: v })} units={units} />
            <span className="hint">,</span>
            <NumberField value={settings.sheetY} onChange={(v) => update({ sheetY: v })} units={units} />
            <span className="hint">{units}</span>
          </div>

          <h4 className="nest-heading">Spacing</h4>
          {numberRow('Between parts', 'spacing', 'Minimum distance between two parts')}
          {numberRow('Sheet margin', 'margin', 'Minimum distance between a part and the sheet edge')}

          <h4 className="nest-heading">Parts</h4>
          <div className="field-row">
            <span className="field-label nest-label">Nest</span>
            <SegControl
              value={settings.selectionOnly ? 'selection' : 'all'}
              options={[
                { value: 'selection', label: 'Selection' },
                { value: 'all', label: 'All objects' },
              ]}
              onChange={(v) => update({ selectionOnly: v === 'selection' })}
            />
          </div>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={settings.freeRotation}
              onChange={(e) => update({ freeRotation: e.target.checked })}
            />
            Free rotation
          </label>
          {!settings.freeRotation && (
            <div className="field-row">
              <span className="field-label nest-label">Rotation step</span>
              <select
                className="input"
                value={settings.rotationStep}
                onChange={(e) => update({ rotationStep: Number(e.target.value) })}
              >
                {ROTATION_STEPS.map((s) => (
                  <option key={s} value={s}>
                    {s === 0 ? 'No rotation' : `${s}°`}
                  </option>
                ))}
              </select>
            </div>
          )}
          <label className="checkbox">
            <input
              type="checkbox"
              checked={settings.allowMirror}
              onChange={(e) => update({ allowMirror: e.target.checked })}
            />
            Allow mirrored parts
          </label>
          <label className={`checkbox nest-indent${settings.allowMirror ? '' : ' disabled'}`}>
            <input
              type="checkbox"
              disabled={!settings.allowMirror}
              checked={settings.keepTextUnmirrored}
              onChange={(e) => update({ keepTextUnmirrored: e.target.checked })}
            />
            Never mirror parts with text
          </label>

          <h4 className="nest-heading">Offcut</h4>
          <SegControl
            value={settings.leftover}
            options={[
              { value: 'center', label: 'Centered', title: 'Pack the parts tightly in the middle of the sheet' },
              { value: 'corner', label: 'Corner', title: 'Keep the largest square free in a corner' },
              { value: 'side', label: 'Side', title: 'Keep a full-width strip free along one edge' },
            ]}
            onChange={(v) => update({ leftover: v })}
          />
          {settings.leftover === 'corner' && (
            <div className="field-row nest-gap">
              <span className="field-label nest-label">Free corner</span>
              <select
                className="input"
                value={settings.corner}
                onChange={(e) => update({ corner: e.target.value as Corner })}
              >
                {(Object.keys(CORNER_LABEL) as Corner[]).map((c) => (
                  <option key={c} value={c}>
                    {CORNER_LABEL[c]}
                  </option>
                ))}
              </select>
            </div>
          )}
          {settings.leftover === 'side' && (
            <div className="field-row nest-gap">
              <span className="field-label nest-label">Free side</span>
              <select
                className="input"
                value={settings.side}
                onChange={(e) => update({ side: e.target.value as Side })}
              >
                {(Object.keys(SIDE_LABEL) as Side[]).map((s) => (
                  <option key={s} value={s}>
                    {SIDE_LABEL[s]}
                  </option>
                ))}
              </select>
            </div>
          )}

          <h4 className="nest-heading">Search</h4>
          <div className="field-row" title="The search keeps improving the layout until this time is up">
            <span className="field-label nest-label">Time limit</span>
            <input
              className="input narrow"
              type="number"
              min={1}
              value={settings.timeLimit}
              onChange={(e) => update({ timeLimit: Math.max(1, Number(e.target.value) || 1) })}
            />
            <span className="hint">s</span>
          </div>
          {engines.length > 1 && (
            <div className="field-row">
              <span className="field-label nest-label">Engine</span>
              <select
                className="input"
                value={settings.engine}
                onChange={(e) => update({ engine: e.target.value })}
              >
                {engines.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="nest-preview-col">
          <NestPreview
            parts={run?.parts ?? null}
            sheet={
              run?.sheet ?? {
                x: settings.sheetX,
                y: settings.sheetY,
                width: settings.sheetWidth,
                height: settings.sheetHeight,
              }
            }
            result={result}
          />
          <NestSummary run={run} message={message} />
        </div>
      </div>
    </Modal>
  );
}

function NestSummary({ run, message }: { run: RunState | null; message: string | null }) {
  const result = run?.result ?? null;
  return (
    <div className="nest-summary" aria-live="polite">
      {message && <p className="hint">{message}</p>}
      {!run && !message && <p className="hint">Press Start to search for a layout.</p>}
      {run && !result && <p className="hint">Preparing {run.parts.length} parts…</p>}
      {result && (
        <>
          <p>
            <strong>{Math.round(result.utilization * 1000) / 10}%</strong> of the sheet used ·{' '}
            {result.placements.length}/{run!.parts.length} parts
            {run!.running ? ` · ${run!.evaluations} layouts tried…` : ` · ${run!.evaluations} layouts tried`}
          </p>
          {result.leftover && (
            <p>
              Largest offcut: {Math.floor(result.leftover.width)} × {Math.floor(result.leftover.height)} mm
            </p>
          )}
          {result.unplaced.length > 0 && (
            <p className="nest-warning">
              {result.unplaced.length} part(s) do not fit; they will be placed next to the sheet.
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** Live SVG preview of the sheet, the parts' cut outlines and the offcut. */
function NestPreview({
  parts,
  sheet,
  result,
}: {
  parts: NestPart[] | null;
  sheet: NestSheet;
  result: NestResult | null;
}) {
  // Lightweight outlines for the preview (the engine keeps full precision).
  const outlines = useMemo(() => {
    const map = new Map<string, NestPart['rings']>();
    for (const p of parts ?? []) {
      const rings = p.rings.length > 0 ? p.rings : p.solids;
      map.set(
        p.id,
        rings.map((r) => simplify(r, 0.2)),
      );
    }
    return map;
  }, [parts]);

  const paths = useMemo(() => {
    if (!result) return [];
    return result.placements.map((pl) => {
      const m = placementMatrix(pl);
      const rings = outlines.get(pl.partId.split('#')[0]) ?? [];
      const d = rings
        .map(
          (r) =>
            'M' +
            r
              .map((p) => {
                const q = applyAffine(m, p);
                return `${(q.x - sheet.x).toFixed(2)} ${(q.y - sheet.y).toFixed(2)}`;
              })
              .join('L') +
            'Z',
        )
        .join('');
      return { id: pl.partId, d };
    });
  }, [result, outlines, sheet.x, sheet.y]);

  const pad = Math.max(sheet.width, sheet.height) * 0.02;
  return (
    <svg
      className="nest-preview"
      viewBox={`${-pad} ${-pad} ${sheet.width + 2 * pad} ${sheet.height + 2 * pad}`}
      role="img"
      aria-label="Nesting preview"
    >
      <rect className="nest-sheet" x={0} y={0} width={sheet.width} height={sheet.height} />
      {result?.leftover && (
        <rect
          className="nest-offcut"
          x={result.leftover.x - sheet.x}
          y={result.leftover.y - sheet.y}
          width={result.leftover.width}
          height={result.leftover.height}
        />
      )}
      {paths.map((p) => (
        <path key={p.id} className="nest-part" d={p.d} fillRule="evenodd" />
      ))}
    </svg>
  );
}
