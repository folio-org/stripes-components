import React from 'react';
import { describe, beforeEach, it } from 'mocha';
import { expect } from 'chai';
import sinon from 'sinon';

import { mount } from '../../../tests/helpers';
import MCLGridRow, { getGridCellClass, areRowsEqual } from '../MCLGridRow';
import gridRowFormatter from '../gridRowFormatter';

describe('getGridCellClass', () => {
  it('returns the base class for regular cells', () => {
    const cls = getGridCellClass(1, 3, true, true);
    expect(cls).to.contain('gridCell');
    expect(cls).to.not.contain('Sticky');
  });

  it('adds sticky class to the first column', () => {
    expect(getGridCellClass(0, 3, true, false)).to.contain('gridCellSticky');
  });

  it('adds sticky end class to the last column', () => {
    expect(getGridCellClass(2, 3, false, true)).to.contain('gridCellStickyEnd');
  });

  it('ignores sticky flags when off', () => {
    expect(getGridCellClass(0, 3)).to.not.contain('Sticky');
  });
});

describe('areRowsEqual', () => {
  const props = { pureRows: true, rowData: {}, rowIndex: 0, selected: false, rowUpdateKey: 1 };

  it('is never equal when pureRows is off', () => {
    expect(areRowsEqual({ ...props, pureRows: false }, { ...props, pureRows: false })).to.be.false;
  });

  it('is equal when all props are identical', () => {
    expect(areRowsEqual(props, { ...props })).to.be.true;
  });

  it('is not equal when a prop changes', () => {
    expect(areRowsEqual(props, { ...props, selected: true })).to.be.false;
    expect(areRowsEqual(props, { ...props, rowUpdateKey: 2 })).to.be.false;
    expect(areRowsEqual(props, { ...props, rowData: {} })).to.be.false;
  });

  it('ignores columnMapping changes', () => {
    expect(areRowsEqual(
      { ...props, columnMapping: { a: 'A' } },
      { ...props, columnMapping: { a: 'B' } },
    )).to.be.true;
  });

  it('is not equal when the set of props differs', () => {
    expect(areRowsEqual(props, { ...props, extra: 1 })).to.be.false;
    expect(areRowsEqual({ ...props, a: undefined }, { ...props, b: undefined })).to.be.false;
  });
});

describe('MCLGridRow', () => {
  const rowData = { name: 'Alice', age: 30 };
  const columns = ['name', 'age'];
  const baseProps = {
    rowData,
    rowIndex: 2,
    rowFormatter: gridRowFormatter,
    visibleColumns: columns,
  };
  const row = () => document.querySelector('[role=row]');
  const cells = () => [...document.querySelectorAll('[role=cell]')];

  describe('default rendering', () => {
    beforeEach(async () => {
      await mount(<MCLGridRow {...baseProps} formatter={{ age: (r) => `${r.age}!` }} />);
    });

    it('renders a row with index data attribute', () => {
      expect(row().getAttribute('data-row-index')).to.equal('row-2');
    });

    it('renders cells, using formatters when present and the raw value otherwise', () => {
      expect(cells().map(c => c.textContent)).to.deep.equal(['Alice', '30!']);
    });

    it('is not focusable or selected', () => {
      expect(row().hasAttribute('tabindex')).to.be.false;
      expect(row().hasAttribute('aria-selected')).to.be.false;
    });
  });

  describe('raw cell values', () => {
    it('renders a React element value instead of "[object Object]"', async () => {
      await mount(<MCLGridRow {...baseProps} rowData={{ name: <b data-test-el>Bold</b>, age: 30 }} />);
      expect(cells()[0].querySelector('[data-test-el]').textContent).to.equal('Bold');
      expect(cells()[0].textContent).to.not.contain('object');
    });

    it('renders nothing for null or undefined, like the legacy MCL', async () => {
      await mount(<MCLGridRow {...baseProps} rowData={{ name: null, age: undefined }} />);
      expect(cells().map(c => c.textContent)).to.deep.equal(['', '']);
    });
  });

  describe('classes and state', () => {
    it('applies interactive and selected classes', async () => {
      await mount(<MCLGridRow {...baseProps} interactive selected />);
      const cls = row().className;
      expect(cls).to.contain('gridBodyRow');
      expect(cls).to.contain('gridInteractive');
      expect(cls).to.contain('gridSelected');
      expect(row().getAttribute('aria-selected')).to.equal('true');
    });

    it('uses selectedClass instead of the default', async () => {
      await mount(<MCLGridRow {...baseProps} selected selectedClass="mine" />);
      expect(row().classList.contains('mine')).to.be.true;
      expect(row().className).to.not.contain('gridSelected');
    });

    it('lets rowProps override defaults', async () => {
      await mount(<MCLGridRow {...baseProps} rowProps={{ 'data-row-index': 'custom', 'data-x': '1' }} />);
      expect(row().getAttribute('data-row-index')).to.equal('custom');
      expect(row().getAttribute('data-x')).to.equal('1');
    });

    it('applies sticky classes to cells', async () => {
      await mount(<MCLGridRow {...baseProps} stickyFirstColumn stickyLastColumn />);
      expect(cells()[0].className).to.contain('gridCellSticky');
      expect(cells()[1].className).to.contain('gridCellStickyEnd');
    });
  });

  describe('no row-level interaction', () => {
    it('does not add a tab stop or click and key handlers, even for a selected interactive row', async () => {
      const onClick = sinon.spy();
      await mount(<MCLGridRow {...baseProps} interactive selected onRowClick={onClick} />);
      expect(row().hasAttribute('tabindex')).to.be.false;
      row().click();
      row().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect(onClick.called).to.be.false;
      expect(row().className).to.not.contain('gridClickableRow');
    });

    it('still passes through whatever the caller puts in rowProps', async () => {
      const onClick = sinon.spy();
      await mount(<MCLGridRow {...baseProps} rowProps={{ onClick, tabIndex: 0 }} />);
      row().click();
      expect(onClick.calledOnce).to.be.true;
      expect(row().getAttribute('tabindex')).to.equal('0');
    });
  });

  describe('custom rowFormatter', () => {
    it('receives the formatter arguments', async () => {
      const rowFormatter = sinon.spy(({ cells: c, rowIndex }) => <div key={rowIndex} data-custom>{c}</div>);
      await mount(
        <MCLGridRow {...baseProps} rowFormatter={rowFormatter} interactive columnMapping={{ name: 'N' }} />
      );
      const args = rowFormatter.firstCall.args[0];
      expect(args.rowIndex).to.equal(2);
      expect(args.rowData).to.equal(rowData);
      expect(args.columns).to.deep.equal(columns);
      expect(args.columnMapping).to.deep.equal({ name: 'N' });
      expect(args.interactive).to.be.true;
      expect(document.querySelector('[data-custom]')).to.not.be.null;
    });
  });

  describe('pureRows', () => {
    const Wrapper = ({ rowFormatter, tick, pure, updateKey }) => (
      <div data-tick={tick}>
        <MCLGridRow
          {...baseProps}
          rowFormatter={rowFormatter}
          pureRows={pure}
          rowUpdateKey={updateKey}
        />
      </div>
    );


    it('skips re-rendering when props are unchanged', async () => {
      // mount() recreates the root, so drive re-render through a stateful host instead
      const rowFormatter = sinon.spy(gridRowFormatter);
      let rerender;
      const Host = () => {
        const [n, setN] = React.useState(0);
        rerender = () => setN(n + 1);
        return <Wrapper rowFormatter={rowFormatter} tick={n} pure updateKey="a" />;
      };
      await mount(<Host />);
      const before = rowFormatter.callCount;
      rerender();
      await new Promise(r => setTimeout(r, 50));
      expect(rowFormatter.callCount).to.equal(before);
    });

    it('re-renders every time without pureRows', async () => {
      const rowFormatter = sinon.spy(gridRowFormatter);
      let rerender;
      const Host = () => {
        const [n, setN] = React.useState(0);
        rerender = () => setN(n + 1);
        return <Wrapper rowFormatter={rowFormatter} tick={n} pure={false} updateKey="a" />;
      };
      await mount(<Host />);
      const before = rowFormatter.callCount;
      rerender();
      await new Promise(r => setTimeout(r, 50));
      expect(rowFormatter.callCount).to.be.above(before);
    });

    it('re-renders when rowUpdateKey changes', async () => {
      const rowFormatter = sinon.spy(gridRowFormatter);
      let bump;
      const Host = () => {
        const [k, setK] = React.useState('a');
        bump = () => setK('b');
        return <Wrapper rowFormatter={rowFormatter} pure updateKey={k} />;
      };
      await mount(<Host />);
      const before = rowFormatter.callCount;
      bump();
      await new Promise(r => setTimeout(r, 50));
      expect(rowFormatter.callCount).to.be.above(before);
    });
  });
});
