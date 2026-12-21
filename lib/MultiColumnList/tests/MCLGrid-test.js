import React from 'react';
import { describe, beforeEach, it } from 'mocha';
import { expect } from 'chai';
import sinon from 'sinon';
import { Button, including, not } from '@folio/stripes-testing';

import {
  Grid,
  GridCell,
  GridEmpty,
  GridHeader,
  GridRow,
  DndPlaceholder,
} from './MCLGridInteractors';
import defaultRowFormatter from '../defaultRowFormatter';
import { mountWithContext } from '../../../tests/helpers';
import MCLGrid, {
  buildGridTemplateColumns,
  getAutoColumnCap,
  MIN_AUTO_COLUMN_CAP,
  shouldFitContainer,
  getCanGoNext,
  getCanGoPrevious,
} from '../MCLGrid';

describe('MCLGrid helpers', () => {
  describe('buildGridTemplateColumns', () => {
    it('sizes omitted columns by content and stretches the last one', () => {
      expect(buildGridTemplateColumns(['a', 'b'])).to.equal(
        'minmax(min-content, max-content) minmax(min-content, 1fr)',
      );
    });

    it('converts numeric widths to px and stretches a scalar last column', () => {
      expect(buildGridTemplateColumns(['a', 'b'], { a: 100, b: 50 })).to.equal('100px minmax(50px, 1fr)');
    });

    it('handles percentages', () => {
      expect(buildGridTemplateColumns(['a', 'b'], { a: '30%' })).to.equal(
        'minmax(min-content, 30cqw) minmax(min-content, 1fr)',
      );
    });

    it('handles {min, max} hints', () => {
      expect(buildGridTemplateColumns(['a', 'b'], { a: { min: 10, max: 20 } })).to.equal(
        'minmax(10px, 20px) minmax(min-content, 1fr)',
      );
    });

    it('uses min-content when a hint has no min', () => {
      expect(buildGridTemplateColumns(['a', 'b'], { a: { max: 20 } })).to.equal(
        'minmax(min-content, 20px) minmax(min-content, 1fr)',
      );
    });

    it('adds a trailing track when the last column is capped', () => {
      expect(buildGridTemplateColumns(['a', 'b'], { b: { max: 80 } })).to.equal(
        'minmax(min-content, max-content) minmax(min-content, 80px) minmax(0, 1fr)',
      );
    });

    it('converts percentages inside hints to container units', () => {
      expect(buildGridTemplateColumns(['a', 'b'], { a: { min: '10%', max: '30%' } })).to.equal(
        'minmax(10cqw, 30cqw) minmax(min-content, 1fr)',
      );
    });

    describe('once measured', () => {
      const cap = getAutoColumnCap(3);

      it('caps an unsized column by its column-count share', () => {
        expect(cap).to.equal(`max(${MIN_AUTO_COLUMN_CAP}px, 100cqw / 3)`);
        expect(buildGridTemplateColumns(['a', 'b', 'c'], {}, { a: 150 })).to.equal(
          `minmax(min-content, min(150px, ${cap})) minmax(min-content, max-content) minmax(min-content, 1fr)`,
        );
      });

      it('shrinks {max} columns, including percentage maxes, to their measured content', () => {
        expect(buildGridTemplateColumns(['a', 'b', 'c'], { a: { max: '40%' }, b: { max: 400 } }, { a: 220, b: 90 }))
          .to.equal(
            'minmax(min-content, min(220px, 40cqw)) minmax(min-content, min(90px, 400px)) minmax(min-content, 1fr)',
          );
      });

      it('keeps a plain percentage exact', () => {
        expect(buildGridTemplateColumns(['a', 'b', 'c'], { a: '40%' }, { a: 220 })).to.equal(
          'minmax(min-content, 40cqw) minmax(min-content, max-content) minmax(min-content, 1fr)',
        );
      });

      it('caps a {min}-only hint and keeps its min', () => {
        expect(buildGridTemplateColumns(['a', 'b', 'c'], { a: { min: 50 } }, { a: 150 })).to.equal(
          `minmax(50px, min(150px, ${cap})) minmax(min-content, max-content) minmax(min-content, 1fr)`,
        );
      });

      it('leaves fixed widths alone', () => {
        expect(buildGridTemplateColumns(['a', 'b', 'c'], { a: 100 }, { a: 150 })).to.equal(
          '100px minmax(min-content, max-content) minmax(min-content, 1fr)',
        );
      });

      it('floors the stretching last column at its measured width, above any author min', () => {
        expect(buildGridTemplateColumns(['a', 'b', 'c'], {}, { c: 300 })).to.match(
          new RegExp(`minmax\\(min\\(300px, ${cap.replace(/[()]/g, '\\$&')}\\), 1fr\\)$`),
        );
        expect(buildGridTemplateColumns(['a', 'b', 'c'], { c: 50 }, { c: 300 })).to.match(
          /minmax\(max\(50px, min\(300px, .+\)\), 1fr\)$/,
        );
      });
    });
  });

  describe('shouldFitContainer', () => {
    it('is true when every column except the last has a width', () => {
      expect(shouldFitContainer(['a', 'b'], { a: 10 })).to.be.true;
    });

    it('is false when a non-last column has no width', () => {
      expect(shouldFitContainer(['a', 'b', 'c'], { a: 10 })).to.be.false;
    });

    it('is true for a single column', () => {
      expect(shouldFitContainer(['a'])).to.be.true;
    });
  });

  describe('getCanGoNext', () => {
    const base = { contentData: [{}, {}], totalCount: 0 };

    it('is false while next is loading', () => {
      expect(getCanGoNext({ ...base, pagingCanGoNextLoading: true, pagingCanGoNext: true })).to.be.false;
    });

    it('respects an explicit pagingCanGoNext', () => {
      expect(getCanGoNext({ ...base, pagingCanGoNext: false })).to.be.false;
      expect(getCanGoNext({ ...base, pagingCanGoNext: true })).to.be.true;
    });

    it('without totalCount, is true only if the last item is missing', () => {
      expect(getCanGoNext(base)).to.be.false;
      expect(getCanGoNext({ ...base, contentData: [{}, undefined] })).to.be.true;
    });

    it('uses offset + length against totalCount', () => {
      expect(getCanGoNext({ ...base, totalCount: 10, pagingOffset: 0 })).to.be.true;
      expect(getCanGoNext({ ...base, totalCount: 10, pagingOffset: 8 })).to.be.false;
    });

    it('compares length to totalCount without an offset', () => {
      expect(getCanGoNext({ ...base, totalCount: 2 })).to.be.false;
      expect(getCanGoNext({ ...base, totalCount: 5 })).to.be.true;
    });
  });

  describe('getCanGoPrevious', () => {
    const base = { contentData: [{}] };

    it('is false while previous is loading', () => {
      expect(getCanGoPrevious({ ...base, pagingCanGoPreviousLoading: true, pagingCanGoPrevious: true })).to.be.false;
    });

    it('respects an explicit pagingCanGoPrevious', () => {
      expect(getCanGoPrevious({ ...base, pagingCanGoPrevious: true })).to.be.true;
    });

    it('uses the offset when given', () => {
      expect(getCanGoPrevious({ ...base, pagingOffset: 0 })).to.be.false;
      expect(getCanGoPrevious({ ...base, pagingOffset: 30 })).to.be.true;
    });

    it('is true when the first item is missing', () => {
      expect(getCanGoPrevious(base)).to.be.false;
      expect(getCanGoPrevious({ contentData: [undefined, {}] })).to.be.true;
    });
  });
});

describe('MCLGrid', () => {
  const data = [
    { name: 'Alice', age: 30 },
    { name: 'Bob', age: 40 },
    { name: 'Carol', age: 50 },
  ];
  const columns = ['name', 'age'];

  describe('rendering', () => {
    beforeEach(async () => {
      await mountWithContext(
        <MCLGrid
          id="grid"
          contentData={data}
          visibleColumns={columns}
          columnMapping={{ name: 'Full name' }}
          formatter={{ age: (r) => `${r.age} yrs` }}
        />
      );
    });

    it('renders a grid with a template', async () => {
      await Grid('grid').has({ role: 'grid', colTemplate: including('minmax') });
    });

    it('renders mapped headers', async () => {
      await Grid('grid').has({ columns: ['Full name', 'age'] });
    });

    it('renders a row per item with formatted cells', async () => {
      await Grid('grid').has({ rowCount: 3 });
      await GridCell({ row: 0, columnIndex: 1 }).has({ content: '30 yrs' });
    });

    it('does not make headers interactive without onHeaderClick', async () => {
      await Grid('grid').has({ headerInteractivity: [false, false] });
    });
  });

  describe('empty state', () => {
    it('renders a string empty message', async () => {
      await mountWithContext(
        <MCLGrid id="grid" contentData={[]} visibleColumns={columns} isEmptyMessage="Nothing here" />
      );
      await GridEmpty({ id: 'grid-empty' }).has({ text: including('Nothing here') });
      await Grid().absent();
    });

    it('renders the grid while loading with no data', async () => {
      await mountWithContext(
        <MCLGrid id="grid" contentData={[]} visibleColumns={columns} loading />
      );
      await Grid().exists();
    });
  });

  describe('headers', () => {
    it('renders interactive headers as native buttons', async () => {
      await mountWithContext(
        <MCLGrid contentData={data} visibleColumns={columns} onHeaderClick={() => {}} />
      );
      await GridHeader('name').has({
        buttonTag: 'BUTTON',
        buttonType: 'button',
        buttonHasRole: false,
        buttonHasTabindex: false,
      });
    });

    it('calls onHeaderClick with metadata when the header button is clicked', async () => {
      const onHeaderClick = sinon.spy();
      await mountWithContext(
        <MCLGrid
          contentData={data}
          visibleColumns={columns}
          columnMapping={{ name: 'Full name' }}
          onHeaderClick={onHeaderClick}
        />
      );
      await GridHeader('Full name').click();
      expect(onHeaderClick.calledOnce).to.be.true;
      expect(onHeaderClick.firstCall.args[1]).to.deep.equal({ name: 'name', alias: 'Full name' });
    });

    it('excludes nonInteractiveHeaders', async () => {
      await mountWithContext(
        <MCLGrid
          contentData={data}
          visibleColumns={columns}
          onHeaderClick={() => {}}
          nonInteractiveHeaders={['age']}
        />
      );
      await Grid().has({ headerInteractivity: [true, false] });
    });

    it('sets aria-sort on the sorted column', async () => {
      await mountWithContext(
        <MCLGrid
          contentData={data}
          visibleColumns={columns}
          sortedColumn="age"
          sortDirection="descending"
        />
      );
      await GridHeader('name').has({ sort: 'none' });
      await GridHeader('age').has({ sort: 'descending' });
    });

    it('applies columnIdPrefix and getHeaderCellClass', async () => {
      await mountWithContext(
        <MCLGrid
          contentData={data}
          visibleColumns={columns}
          columnIdPrefix="pre"
          getHeaderCellClass={(col) => `custom-${col}`}
        />
      );
      await GridHeader({ id: 'pre-list-column-name' }).has({ className: including('custom-name') });
    });
  });

  describe('rows', () => {
    it('rows are not focusable and have no click handling, even if onRowClick is passed', async () => {
      const onRowClick = sinon.spy();
      await mountWithContext(
        <MCLGrid contentData={data} visibleColumns={columns} onRowClick={onRowClick} />
      );
      await GridRow({ index: 1 }).has({ focusable: false });
      await GridRow({ index: 1 }).click();
      expect(onRowClick.called).to.be.false;
    });

    it('marks the selected row via isSelected', async () => {
      await mountWithContext(
        <MCLGrid contentData={data} visibleColumns={columns} selectedRow={data[2]} />
      );
      await GridRow({ index: 0 }).has({ selected: false });
      await GridRow({ index: 1 }).has({ selected: false });
      await GridRow({ index: 2 }).has({ selected: true });
    });

    it('uses a custom rowFormatter', async () => {
      const rowFormatter = ({ cells, rowIndex }) => (
        <div key={rowIndex} data-custom-row>{cells}</div>
      );
      await mountWithContext(
        <MCLGrid contentData={data} visibleColumns={columns} rowFormatter={rowFormatter} />
      );
      await Grid().has({ customRowCount: 3 });
    });
  });

  describe('legacy class props', () => {
    it('getCellClass receives the default class, row data and column, and returns the cell class', async () => {
      const getCellClass = sinon.spy((defaultClass) => `${defaultClass} extra-cell`);
      await mountWithContext(
        <MCLGrid contentData={data} visibleColumns={columns} getCellClass={getCellClass} />
      );
      await GridCell({ row: 0, columnIndex: 0 }).has({ className: including('extra-cell') });
      await GridCell({ row: 2, columnIndex: 1 }).has({ className: including('gridCell') });
      await GridHeader('name').perform((el) => expect(el.classList.contains('extra-cell')).to.be.false);
      expect(getCellClass.firstCall.args[1]).to.equal(data[0]);
      expect(getCellClass.firstCall.args[2]).to.equal('name');
    });

    it('getRowContainerClass receives the default class and returns the table class', async () => {
      await mountWithContext(
        <MCLGrid
          id="grid"
          contentData={data}
          visibleColumns={columns}
          getRowContainerClass={(def) => `${def} extra-table`}
        />
      );
      await Grid('grid').has({ tableClass: including('extra-table') });
      await Grid('grid').has({ tableClass: including('gridTable') });
    });

    it('headerRowClass is added to the header row', async () => {
      await mountWithContext(
        <MCLGrid contentData={data} visibleColumns={columns} headerRowClass="extra-header" />
      );
      await GridHeader('name').perform((el) => {
        expect(el.parentElement.className).to.contain('extra-header');
        expect(el.parentElement.className).to.contain('gridHeaderRow');
      });
    });

    it('striped={false} turns row striping off', async () => {
      await mountWithContext(<MCLGrid id="grid" contentData={data} visibleColumns={columns} striped={false} />);
      await Grid('grid').has({ tableClass: including('gridTableUnstriped') });
    });

    it('stripes by default', async () => {
      await mountWithContext(<MCLGrid id="grid" contentData={data} visibleColumns={columns} />);
      await Grid('grid').has({ tableClass: not(including('gridTableUnstriped')) });
    });
  });

  describe('columnOverflow, onScroll and scrollToIndex', () => {
    const manyRows = Array.from({ length: 60 }, (_, i) => ({ name: `Person ${i}`, age: i }));
    const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

    it('columnOverflow lets only the named column overflow its cells', async () => {
      await mountWithContext(
        <MCLGrid contentData={data} visibleColumns={columns} columnOverflow={{ age: true }} />
      );
      await GridCell({ row: 0, columnIndex: 1 }).has({ className: including('gridCellOverflow') });
      await GridCell({ row: 0, columnIndex: 0 }).has({ className: not(including('gridCellOverflow')) });
    });

    it('onScroll receives the event and the scroll offsets', async () => {
      const onScroll = sinon.spy();
      await mountWithContext(
        <div style={{ height: 200, display: 'flex', flexDirection: 'column' }}>
          <style>{'[role=grid] { content-visibility: visible !important; }'}</style>
          <MCLGrid autosize contentData={manyRows} visibleColumns={columns} onScroll={onScroll} />
        </div>
      );
      await Grid().perform(async (el) => {
        const wrapper = el.querySelector('[class*=gridScrollWrapper]');
        wrapper.scrollTop = 40;
        await sleep(100);
        expect(onScroll.called).to.be.true;
        const [event, top, left] = onScroll.lastCall.args;
        expect(event.type).to.equal('scroll');
        expect(top).to.equal(wrapper.scrollTop);
        expect(left).to.equal(0);
      });
    });

    it('scrollToIndex brings that row to the top of the visible rows', async () => {
      await mountWithContext(
        <div style={{ height: 200, display: 'flex', flexDirection: 'column' }}>
          <style>{'[role=grid] { content-visibility: visible !important; }'}</style>
          <MCLGrid autosize contentData={manyRows} visibleColumns={columns} scrollToIndex={40} />
        </div>
      );
      await Grid().has({ scrolled: true });
      await GridRow({ index: 40 }).perform((row) => {
        const header = row.parentElement.querySelector('[role=row]').getBoundingClientRect();
        expect(Math.abs(row.getBoundingClientRect().top - header.bottom)).to.be.lessThan(2);
      });
    });

    it('scrollToIndex of 0 leaves the scroll position alone', async () => {
      await mountWithContext(
        <div style={{ height: 200, display: 'flex', flexDirection: 'column' }}>
          <style>{'[role=grid] { content-visibility: visible !important; }'}</style>
          <MCLGrid autosize contentData={manyRows} visibleColumns={columns} />
        </div>
      );
      await Grid().has({ scrollTop: 0 });
    });
  });

  describe('derived columns and containerRef', () => {
    const rich = [{ name: 'Alice', age: 30, id: 'a1', secret: 'x' }];

    it('derives columns from the first item when visibleColumns is omitted', async () => {
      await mountWithContext(<MCLGrid contentData={rich} />);
      await Grid().has({ columns: ['name', 'age', 'id', 'secret'] });
    });

    it('leaves out rowMetadata and headerMetadata keys from derived columns', async () => {
      await mountWithContext(
        <MCLGrid contentData={rich} rowMetadata={['id']} headerMetadata={['secret']} />
      );
      await Grid().has({ columns: ['name', 'age'] });
    });

    it('an explicit visibleColumns wins over derivation', async () => {
      await mountWithContext(<MCLGrid contentData={rich} visibleColumns={['age']} rowMetadata={['age']} />);
      await Grid().has({ columns: ['age'] });
    });

    it('containerRef receives the grid element, as a function or an object', async () => {
      const fnRef = sinon.spy();
      await mountWithContext(<MCLGrid id="grid" contentData={data} visibleColumns={columns} containerRef={fnRef} />);
      await Grid('grid').exists();
      expect(fnRef.lastCall.args[0].id).to.equal('grid');

      const objRef = React.createRef();
      await mountWithContext(<MCLGrid id="grid2" contentData={data} visibleColumns={columns} containerRef={objRef} />);
      await Grid('grid2').exists();
      expect(objRef.current.id).to.equal('grid2');
    });
  });

  describe('hotKeys', () => {
    const press = (el, key, keyCode) => {
      el.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true }));
      el.dispatchEvent(new KeyboardEvent('keyup', { key, keyCode, bubbles: true }));
    };

    it('runs a handler for its keyMap sequence while focus is inside the grid', async () => {
      const onEnter = sinon.spy();
      await mountWithContext(
        <MCLGrid
          id="grid"
          contentData={data}
          visibleColumns={columns}
          rowProps={{ tabIndex: 0 }}
          hotKeys={{ keyMap: { openRow: 'enter' }, handlers: { openRow: onEnter } }}
        />
      );
      await GridRow({ index: 0 }).focus();
      await GridRow({ index: 0 }).perform((row) => press(row, 'Enter', 13));
      expect(onEnter.calledOnce).to.be.true;
    });

    it('does not run handlers when focus is outside the grid', async () => {
      const onEnter = sinon.spy();
      await mountWithContext(
        <div>
          <button type="button" id="outside">outside</button>
          <MCLGrid
            contentData={data}
            visibleColumns={columns}
            hotKeys={{ keyMap: { openRow: 'enter' }, handlers: { openRow: onEnter } }}
          />
        </div>
      );
      await Button('outside').focus();
      await Button('outside').perform((btn) => press(btn, 'Enter', 13));
      expect(onEnter.called).to.be.false;
    });

    it('renders the same grid without hotKeys', async () => {
      await mountWithContext(<MCLGrid id="grid" contentData={data} visibleColumns={columns} />);
      await Grid('grid').has({ role: 'grid' });
    });
  });

  describe('legacy rowFormatter', () => {
    it('rows get role="row" even though the legacy formatter does not set it', async () => {
      await mountWithContext(
        <MCLGrid contentData={data} visibleColumns={columns} rowFormatter={defaultRowFormatter} />
      );
      await Grid().has({ rowCount: 3 });
      await GridRow({ index: 0 }).has({ role: 'row' });
      await GridRow({ index: 1 }).has({ role: 'row' });
      await GridRow({ index: 2 }).has({ role: 'row' });
    });

    it('is not focusable', async () => {
      await mountWithContext(
        <MCLGrid contentData={data} visibleColumns={columns} rowFormatter={defaultRowFormatter} />
      );
      await GridRow({ index: 0 }).has({ focusable: false });
      await GridRow({ index: 1 }).has({ focusable: false });
      await GridRow({ index: 2 }).has({ focusable: false });
    });

    it('keeps a role the formatter chose itself', async () => {
      const rowFormatter = ({ cells, rowClass, rowIndex, rowProps }) => (
        <div key={rowIndex} role="presentation" className={rowClass} {...rowProps}>{cells}</div>
      );
      await mountWithContext(<MCLGrid contentData={data} visibleColumns={columns} rowFormatter={rowFormatter} />);
      await GridRow({ index: 0 }).has({ role: 'presentation' });
    });
  });

  describe('dndProvided', () => {
    it('renders the placeholder after the rows, spanning the grid', async () => {
      await mountWithContext(
        <MCLGrid
          id="grid"
          contentData={data}
          visibleColumns={columns}
          dndProvided={{ placeholder: <div data-test-dnd-placeholder /> }}
        />
      );
      await DndPlaceholder().has({ parentClass: including('gridDndPlaceholder') });
      await Grid('grid').has({ dndPlaceholderLast: true });
    });

    it('renders nothing extra without a placeholder', async () => {
      await mountWithContext(<MCLGrid id="grid" contentData={data} visibleColumns={columns} dndProvided={{}} />);
      await Grid('grid').has({ hasDndPlaceholder: false });
    });
  });

  describe('loading and paging', () => {
    it('shows a loading indicator', async () => {
      await mountWithContext(
        <MCLGrid contentData={data} visibleColumns={columns} loading />
      );
      await Grid().has({ loading: true });
    });

    it('renders paging controls for prev/next paging', async () => {
      await mountWithContext(
        <MCLGrid
          id="grid"
          contentData={data}
          visibleColumns={columns}
          pagingType="prev-next"
          pagingOffset={0}
          totalCount={10}
          pageAmount={3}
          onNeedMoreData={() => {}}
        />
      );
      await Grid('grid').has({ hasPagingButtons: true });
    });

    it('does not render paging controls without a pagingType', async () => {
      await mountWithContext(
        <MCLGrid contentData={data} visibleColumns={columns} />
      );
      await Grid().has({ buttonCount: 0 });
    });
  });
});
