import { useMemo, useState } from 'react';
import {
  DPI_72,
  DPI_96,
  resolveImportSize,
  type ImportSizeRequest,
} from '@/state/importSizeGuard';
import { Modal } from './common';

type Option = 'dpi96' | 'dpi72' | 'width' | 'fit';

const fmt = (mm: number) => (Math.round(mm * 10) / 10).toLocaleString('en-US', { maximumFractionDigits: 1 });

/**
 * The SVG has no physical size: let the user pick one, and say what each
 * choice means for the parts (real dimensions or not) and for the machine.
 */
export function ImportSizeDialog({ request, onDone }: { request: ImportSizeRequest; onDone: () => void }) {
  const [option, setOption] = useState<Option>('dpi96');
  const [widthMm, setWidthMm] = useState(() => Math.round(request.width * DPI_96 * 10) / 10);
  const [enlargeBed, setEnlargeBed] = useState(false);
  const { bed } = request;

  const fitScale = Math.min(bed.width / request.width, bed.height / request.height) * 0.95;
  const scales: Record<Option, number> = {
    dpi96: DPI_96,
    dpi72: DPI_72,
    width: widthMm > 0 ? widthMm / request.width : DPI_96,
    fit: fitScale,
  };
  const scale = scales[option];
  const size = { width: request.width * scale, height: request.height * scale };
  const tooBig = size.width > bed.width + 1e-6 || size.height > bed.height + 1e-6;
  const newBed = useMemo(
    () => ({ width: Math.max(bed.width, Math.ceil(size.width)), height: Math.max(bed.height, Math.ceil(size.height)) }),
    [bed.width, bed.height, size.width, size.height],
  );

  const finish = (ok: boolean) => {
    resolveImportSize(
      ok ? { kind: 'scale', mmPerUnit: scale, ...(tooBig && enlargeBed ? { enlargeBed: newBed } : {}) } : null,
    );
    onDone();
  };

  const radio = (value: Option, label: string, hint: string) => (
    <label className="import-size-option">
      <input type="radio" name="import-size" checked={option === value} onChange={() => setOption(value)} />
      <span>
        <strong>{label}</strong>
        <span className="hint"> — {fmt(request.width * scales[value])} × {fmt(request.height * scales[value])} mm</span>
        <br />
        <span className="hint">{hint}</span>
      </span>
    </label>
  );

  return (
    <Modal
      title="Size of the imported drawing"
      onClose={() => finish(false)}
      width={520}
      footer={
        <>
          <button type="button" className="btn" onClick={() => finish(false)}>
            Cancel import
          </button>
          <button type="button" className="btn primary" onClick={() => finish(true)}>
            Import
          </button>
        </>
      }
    >
      <p style={{ marginTop: 0 }}>
        <strong>{request.fileName}</strong> has no physical units (no mm, cm or in), so its real
        size is unknown. Choose how big it is:
      </p>
      {radio('dpi96', 'Standard (96 DPI)', 'Inkscape, browsers and most web tools.')}
      {radio('dpi72', 'Older tools (72 DPI)', 'Illustrator and some CorelDRAW or PDF exports.')}
      <label className="import-size-option">
        <input type="radio" name="import-size" checked={option === 'width'} onChange={() => setOption('width')} />
        <span>
          <strong>Exact width</strong>{' '}
          <input
            className="input"
            style={{ width: 90 }}
            type="number"
            min={0.1}
            step={0.1}
            value={widthMm}
            aria-label="Width in millimetres"
            onFocus={() => setOption('width')}
            onChange={(e) => setWidthMm(Number(e.target.value) || 0)}
          />{' '}
          mm <span className="hint">(height {fmt(request.height * scales.width)} mm, proportions kept)</span>
          <br />
          <span className="hint">When you know one real dimension of the drawing.</span>
        </span>
      </label>
      {radio(
        'fit',
        'Shrink or stretch to fit the bed',
        'The drawing no longer has its real dimensions: parts that slot together or holes for screws will not match.',
      )}

      {tooBig && (
        <div className="import-size-warning">
          <p className="import-size-alert" style={{ margin: '8px 0 4px' }}>
            {fmt(size.width)} × {fmt(size.height)} mm is larger than the {fmt(bed.width)} × {fmt(bed.height)} mm bed.
            Parts outside the bed cannot be cut until you move them; a job that goes there sends the
            head past the work area.
          </p>
          <label className="checkbox">
            <input type="checkbox" checked={enlargeBed} onChange={(e) => setEnlargeBed(e.target.checked)} />
            Enlarge the bed to {fmt(newBed.width)} × {fmt(newBed.height)} mm
          </label>
          {enlargeBed && (
            <p className="hint" style={{ margin: '4px 0 0' }}>
              Only if your machine really travels that far: the bed is the work area OpenBurn checks
              jobs against.
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
