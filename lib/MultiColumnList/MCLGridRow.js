import React, { memo } from 'react';
import PropTypes from 'prop-types';
import classnames from 'classnames';

import css from './MCLGrid.css';

export function getGridCellClass(colIndex, columnCount, stickyFirstColumn, stickyLastColumn) {
  if (stickyFirstColumn && colIndex === 0) return `${css.gridCell} ${css.gridCellSticky}`;
  if (stickyLastColumn && colIndex === columnCount - 1) return `${css.gridCell} ${css.gridCellStickyEnd}`;
  return css.gridCell;
}

// Enter/Space only activate the row itself; inside controls (links, checkboxes) keep their own behavior.
function activateRow(e, row, onRowClick) {
  e.preventDefault();
  e.stopPropagation();
  onRowClick(e, row);
}

const hasOwn = Object.prototype.hasOwnProperty;

// Props that are passed to the row but don't change what it renders on their own. If something else
// changes and the row does render, it still receives their latest values.
const IGNORED_WHEN_PURE = ['columnMapping'];

/* Whether a row can be left as it is. Without `pureRows` rows always render along with the grid.
 * With it, a row renders only when one of its props changed - its data, `rowUpdateKey` (the
 * result of the grid's `rowUpdater`), whether it's selected, or any of the props shared by every row.
 */
export function areRowsEqual(prev, next) {
  if (!next.pureRows) return false;

  const prevKeys = Object.keys(prev).filter(key => !IGNORED_WHEN_PURE.includes(key));
  const nextKeys = Object.keys(next).filter(key => !IGNORED_WHEN_PURE.includes(key));

  if (prevKeys.length !== nextKeys.length) return false;

  return nextKeys.every(key => hasOwn.call(prev, key) && Object.is(prev[key], next[key]));
}

const MCLGridRow = ({
  columnMapping,
  columnOverflow,
  formatter,
  getCellClass,
  interactive,
  onRowClick,
  rowData,
  rowFormatter,
  rowIndex,
  rowOffset = 0,
  rowProps,
  selected,
  selectedClass,
  stickyFirstColumn,
  stickyLastColumn,
  visibleColumns,
}) => {
  const rowClass = classnames(
    css.gridBodyRow,
    { [selectedClass || css.gridSelected]: selected },
    { [css.gridInteractive]: interactive },
    { [css.gridClickableRow]: onRowClick },
  );

  return rowFormatter({
    rowIndex,
    rowClass,
    rowData,
    rowProps: {
      // 1-based; the header row is row 1, and a paged slice continues after the rows before it
      'aria-rowindex': rowOffset + rowIndex + 2,
      'aria-selected': selected || undefined,
      'data-row-index': `row-${rowIndex}`,
      tabIndex: onRowClick ? 0 : undefined,
      onClick: onRowClick ? (e) => activateRow(e, rowData, onRowClick) : undefined,
      onKeyDown: onRowClick ? (e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          activateRow(e, rowData, onRowClick);
        }
      } : undefined,
      ...rowProps,
    },
    cells: visibleColumns.map((col, i) => {
      // columnOverflow lets a column's content (e.g. a dropdown menu) show outside its cell
      const cellClass = classnames(
        getGridCellClass(i, visibleColumns.length, stickyFirstColumn, stickyLastColumn),
        { [css.gridCellOverflow]: columnOverflow?.[col] },
      );

      return (
        <div
          key={col}
          // same signature as the legacy MCL: it receives the default class and returns the class to use
          className={typeof getCellClass === 'function' ? getCellClass(cellClass, rowData, col) : cellClass}
          role="cell"
          aria-colindex={i + 1}
          data-col-index={i}
        >
          {formatter?.[col] ? formatter[col](rowData) : String(rowData[col])}
        </div>
      );
    }),
    columns: visibleColumns,
    columnMapping,
    interactive,
  });
};

MCLGridRow.propTypes = {
  columnMapping: PropTypes.object,
  columnOverflow: PropTypes.object,
  formatter: PropTypes.object,
  getCellClass: PropTypes.func,
  interactive: PropTypes.bool,
  onRowClick: PropTypes.func,
  rowData: PropTypes.object.isRequired,
  rowFormatter: PropTypes.func.isRequired,
  rowIndex: PropTypes.number.isRequired,
  rowOffset: PropTypes.number,
  rowProps: PropTypes.object,
  selected: PropTypes.bool,
  selectedClass: PropTypes.string,
  stickyFirstColumn: PropTypes.bool,
  stickyLastColumn: PropTypes.bool,
  visibleColumns: PropTypes.arrayOf(PropTypes.string).isRequired,
};

// `pureRows` and `rowUpdateKey` are only read by `areRowsEqual`: the first turns skipping on, the second
// is there so that a change in it makes the row render again.
const MemoizedMCLGridRow = memo(MCLGridRow, areRowsEqual);

MemoizedMCLGridRow.displayName = 'MCLGridRow';

export default MemoizedMCLGridRow;
