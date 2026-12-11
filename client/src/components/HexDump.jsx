import { useState } from 'react';
import { FRAME_FIELDS, fieldAt, hexToBytes } from '../lib/frameLayout';

function readLE(bytes, offset, size) {
  let v = 0n;
  for (let i = size - 1; i >= 0; i--) v = (v << 8n) | BigInt(parseInt(bytes[offset + i], 16));
  return v.toString();
}

export default function HexDump({ hex }) {
  const [active, setActive] = useState(null);
  const bytes = hexToBytes(hex);
  if (!bytes.length) return <p className="muted">Raw bytes not available.</p>;

  const rows = [];
  for (let i = 0; i < bytes.length; i += 16) rows.push(i);
  const activeField = active != null ? FRAME_FIELDS[active] : null;

  return (
    <div className="hexdump">
      <div className="hex-grid mono">
        {rows.map((start) => (
          <div key={start} className="hex-row">
            <span className="hex-offset">{start.toString(16).padStart(4, '0')}</span>
            {bytes.slice(start, start + 16).map((b, j) => {
              const idx = start + j;
              const f = fieldAt(idx);
              const fi = FRAME_FIELDS.indexOf(f);
              return (
                <span
                  key={idx}
                  className={`hex-byte ${active === fi ? 'on' : ''} ${active != null && active !== fi ? 'dim' : ''}`}
                  style={{ '--c': f?.color }}
                  onMouseEnter={() => setActive(fi)}
                  onMouseLeave={() => setActive(null)}
                >
                  {b}
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <div className="hex-legend">
        {FRAME_FIELDS.filter((f) => f.name !== 'reserved').map((f) => {
          const fi = FRAME_FIELDS.indexOf(f);
          return (
            <button
              key={f.name}
              type="button"
              className={`hex-field ${active === fi ? 'on' : ''}`}
              style={{ '--c': f.color }}
              onMouseEnter={() => setActive(fi)}
              onMouseLeave={() => setActive(null)}
            >
              <i />
              {f.name}
              <span className="mono">
                @{f.offset}+{f.size}
              </span>
            </button>
          );
        })}
      </div>
      <p className="hex-readout mono">
        {activeField && activeField.name !== 'body' && activeField.name !== 'reserved'
          ? `${activeField.name} = ${readLE(bytes, activeField.offset, activeField.size)}  (little-endian, ${activeField.size} byte${activeField.size > 1 ? 's' : ''})`
          : 'hover a byte or field to decode it'}
      </p>
    </div>
  );
}
