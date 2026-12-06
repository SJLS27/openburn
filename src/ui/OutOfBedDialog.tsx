import { describeOverflow, hasNegativeCoordinates, type BedOverflow } from '@/gcode/bedBounds';
import { Modal } from './common';

interface Props {
  overflow: BedOverflow;
  /** What is about to run: the job itself or the frame around it. */
  kind: 'job' | 'frame';
  /** Device setting: refuse moves to negative coordinates. */
  forbidNegative: boolean;
  onCancel: () => void;
  onProceed: () => void;
}

/**
 * Shown before a job or frame that leaves the bed. Negative coordinates are
 * the dangerous case: on most diode/CO2 machines the head hits the frame past
 * the origin, skips steps and everything after it is cut in the wrong place.
 */
export function OutOfBedDialog({ overflow, kind, forbidNegative, onCancel, onProceed }: Props) {
  const negative = hasNegativeCoordinates(overflow);
  const blocked = negative && forbidNegative;
  const what = kind === 'job' ? 'job' : 'frame';
  return (
    <Modal
      title="Outside the work area"
      onClose={onCancel}
      width={460}
      footer={
        <>
          <button type="button" className="btn primary" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn danger"
            disabled={blocked}
            onClick={onProceed}
            title={blocked ? 'Negative coordinates are refused in Settings → Device' : undefined}
          >
            {kind === 'job' ? 'Start anyway' : 'Frame anyway'}
          </button>
        </>
      }
    >
      <p style={{ marginTop: 0 }}>This {what} goes outside the bed:</p>
      <ul style={{ margin: '0 0 8px', paddingLeft: 18 }}>
        {describeOverflow(overflow).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {negative && (
        <p className="hint">
          Most machines cannot move past their origin: the head runs into the frame, the motors
          skip steps and everything cut afterwards is offset. Move the parts back onto the bed.
        </p>
      )}
      {!negative && (
        <p className="hint">
          The head will travel beyond the bed size. If the machine cannot reach that far, it may hit
          its end stops and lose its position.
        </p>
      )}
      {blocked && (
        <p className="nest-warning" style={{ marginBottom: 0 }}>
          Negative coordinates are refused in Settings → Device.
        </p>
      )}
    </Modal>
  );
}
