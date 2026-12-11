import { render, screen, fireEvent } from '@testing-library/react';
import HexDump from '../components/HexDump';

// seq = 300 (0x012c) little-endian at offset 16
const bytes = new Array(56).fill('00');
bytes[16] = '2c';
bytes[17] = '01';
const hex = bytes.join('');

describe('HexDump', () => {
  it('renders 56 bytes in rows of 16', () => {
    const { container } = render(<HexDump hex={hex} />);
    expect(container.querySelectorAll('.hex-byte')).toHaveLength(56);
    expect(container.querySelectorAll('.hex-row')).toHaveLength(4);
  });

  it('decodes a field when hovered', () => {
    render(<HexDump hex={hex} />);
    fireEvent.mouseEnter(screen.getByRole('button', { name: /^seq/ }));
    expect(screen.getByText(/seq = 300/)).toBeInTheDocument();
  });

  it('handles a missing frame', () => {
    render(<HexDump hex="" />);
    expect(screen.getByText(/not available/)).toBeInTheDocument();
  });
});
