import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import classnames from 'classnames';
import { useIntl } from 'react-intl';
import { debounce, isEqual, isNil, noop, uniqueId } from 'lodash';
import css from './MCLGrid.css';
import { MCLPagingTypes } from '../..';
import SRStatus from '../SRStatus';
import Icon from '../Icon';
import EmptyMessage from '../EmptyMessage';
import { dataChangedOrLess, CHANGE_DIFFERENCE, CHANGE_LESSDATA } from './MCLRenderer';
import { getNextFocusable } from '../../util/getFocusableElements';
import PrevNextPaginationRow from './PrevNextPaginationRow';
import gridRowFormatter from './gridRowFormatter';
import MCLGridRow, { getGridCellClass } from './MCLGridRow';
import { calculateColumnWidth3q } from './calculateWidth';

/* This component is a functional rewrite of MCL, focusing on a
 * CSS replacement for column-sizing logic.
 */

function toTrackSize(value) {
  if (typeof value === 'number') return `${value}px`;
  return value;
}

function isPercentage(value) {
  return typeof value === 'string' && value.trim().endsWith('%');
}

function getMinSide(width) {
  if (width === undefined) return 'min-content';
  if (typeof width === 'object' && width !== null) {
    return width.min !== undefined ? toTrackSize(width.min) : 'min-content';
  }
  // A percentage is a share of the available width rather than a size the column must keep, so
  // it may give way down to what its content needs instead of forcing the grid wider.
  if (isPercentage(width)) return 'min-content';
  return toTrackSize(width);
}

/* Measures the columns that have no `columnWidths` entry with the same third-quartile heuristic as the
 * legacy renderer (calculateColumnWidth3q). It reads the natural (max-content) width of the header and of
 * the first rows' cells, so it must run while those columns are still sized by max-content.
 * Cell padding is part of what is measured, so no extra width is added.
 */
const MEASURE_SAMPLE_SIZE = 50;

function getNaturalWidth(el) {
  const range = document.createRange();
  range.selectNodeContents(el);
  const { paddingLeft, paddingRight } = window.getComputedStyle(el);
  return range.getBoundingClientRect().width + parseFloat(paddingLeft) + parseFloat(paddingRight);
}

export function measureAutoColumns(tableEl, columns, columnWidths = {}) {
  const measured = {};
  columns.forEach((col, index) => {
    // the last column stretches, and explicit widths are already resolved by the template
    if (columnWidths[col] !== undefined || index === columns.length - 1) return;
    const selector = `[data-col-index="${index}"]`;
    const header = tableEl.querySelector(`[role="columnheader"]${selector}`);
    const cells = Array.from(tableEl.querySelectorAll(`[role="cell"]${selector}`)).slice(0, MEASURE_SAMPLE_SIZE);
    if (!header || !cells.length) return;
    // the header's inner wrapper is width: 100%, so sum its children instead of measuring the wrapper
    const inner = header.querySelector('[data-header-inner]');
    const { paddingLeft, paddingRight } = window.getComputedStyle(header);
    const headerWidth = inner
      ? Array.from(inner.children).reduce((sum, el) => sum + el.getBoundingClientRect().width, 0)
        + parseFloat(paddingLeft) + parseFloat(paddingRight)
      : getNaturalWidth(header);
    measured[col] = Math.ceil(calculateColumnWidth3q(
      { cache: cells.map(getNaturalWidth) },
      { request: () => headerWidth },
      col,
      0,
    ));
  });
  return measured;
}

export function buildGridTemplateColumns(columns, columnWidths = {}, measuredWidths = {}) {
  const trackSizes = columns.map((col, index) => {
    const width = columnWidths[col];
    const isLast = index === columns.length - 1;
    const hasMax = typeof width === 'object' && width !== null && width.max !== undefined;

    // Mirrors MCLRenderer.js's renderCells: the last column stretches to fill any
    // remaining container width unless its columnWidths entry explicitly defines a
    // `max` - true for omitted columns, scalar widths, and {min}-only hints alike
    // (get(columnWidthsProp, `${col}.max`) is undefined in all three of those cases).
    if (isLast && !hasMax) {
      return `minmax(${getMinSide(width)}, 1fr)`;
    }

    // Unsized column: once measured, content up to the third-quartile width sets the track and longer
    // values wrap (never narrower than min-content); before that, the widest content wins.
    const measured = measuredWidths[col] !== undefined ? `${measuredWidths[col]}px` : 'max-content';
    if (width === undefined) {
      return `minmax(min-content, ${measured})`;
    }
    if (typeof width === 'object' && width !== null) {
      return `minmax(${getMinSide(width)}, ${width.max !== undefined ? toTrackSize(width.max) : measured})`;
    }
    // Percentage: up to its share of the container, but never narrower than its content (e.g. the header).
    if (isPercentage(width)) {
      return `minmax(min-content, ${width})`;
    }
    return toTrackSize(width);
  });

  // Row/header boxes only span to the last *explicit* track line (grid-column: 1 / -1),
  // so when the real last column is capped by a max (no track above stretches), any
  // leftover container width sits outside all defined tracks and row backgrounds stop
  // short of the container edge. This synthetic trailing track has no data column/cell
  // rendered into it - it exists purely so spanning row boxes reach the container edge,
  // without changing any real column's width.
  // It is only added when the last column is capped: otherwise the last column's own `1fr`
  // reaches the edge, and a second `1fr` track would just take half of the leftover space.
  const lastWidth = columnWidths[columns[columns.length - 1]];
  const lastIsCapped = typeof lastWidth === 'object' && lastWidth !== null && lastWidth.max !== undefined;
  if (lastIsCapped) trackSizes.push('minmax(0, 1fr)');
  return trackSizes.join(' ');
}

/* When every column but the last has an explicit width, the tracks can be sized from the container
 * (percentages, hints and fixed sizes all resolve without looking at the content), so the grid can be
 * exactly as wide as the container and only grows beyond it when the minimum widths don't fit.
 * Otherwise (a column sized by its content) the grid is as wide as that content needs.
 */
export function shouldFitContainer(columns, columnWidths = {}) {
  return columns.slice(0, -1).every((col) => columnWidths[col] !== undefined);
}

export function getCanGoNext({
  contentData,
  pagingCanGoNext,
  pagingCanGoNextLoading,
  pagingOffset,
  totalCount,
}) {
  if (pagingCanGoNextLoading) return false;
  if (!isNil(pagingCanGoNext)) return pagingCanGoNext;

  const lastItemMissing = !contentData[contentData.length - 1];
  if (!totalCount) return lastItemMissing;
  if (!isNil(pagingOffset)) return (pagingOffset + contentData.length) !== totalCount;
  return contentData.length !== totalCount || lastItemMissing;
}

export function getCanGoPrevious({
  contentData,
  pagingCanGoPrevious,
  pagingCanGoPreviousLoading,
  pagingOffset,
}) {
  if (pagingCanGoPreviousLoading) return false;
  if (!isNil(pagingCanGoPrevious)) return pagingCanGoPrevious;
  if (!isNil(pagingOffset)) return pagingOffset !== 0;
  return !contentData[0];
}

// contentData may be a sparse array when paging a slice at a time, so the first/last
// populated indices come from its keys rather than from its length.
function getDataIndices(contentData) {
  const keys = Object.keys(contentData);
  if (!keys.length) return { dataStartIndex: 0, dataEndIndex: 0, isSparse: false };
  return {
    dataStartIndex: Number.parseInt(keys[0], 10),
    dataEndIndex: Number.parseInt(keys[keys.length - 1], 10),
    isSparse: keys.length !== contentData.length,
  };
}

const MCLGrid = ({
  autosize,
  columnIdPrefix,
  columnMapping = {},
  columnWidths = {},
  contentData,
  formatter,
  getHeaderCellClass,
  headerMetadata,
  hidePageIndices,
  id,
  interactive = true,
  isEmptyMessage,
  isSelected = ({ item, criteria }) => isEqual(item, criteria),
  loading: loadingProp,
  maxHeight,
  nonInteractiveHeaders = [],
  onHeaderClick,
  onNeedMoreData,
  onRowClick,
  pageAmount = 30,
  pagingCanGoNext,
  pagingCanGoNextLoading,
  pagingCanGoPrevious,
  pagingCanGoPreviousLoading,
  pagingOffset,
  pagingType,
  dataEndReached = false,
  pureRows = false,
  rowFormatter = gridRowFormatter,
  rowProps,
  rowUpdater = noop,
  selectedClass,
  selectedRow,
  showSortIndicator = false,
  sortableFields = [],
  sortDirection,
  sortedColumn,
  sortOrder,
  stickyFirstColumn,
  stickyLastColumn,
  totalCount,
  visibleColumns,
}) => {
  const { formatMessage } = useIntl();
  const [measuredWidths, setMeasuredWidths] = useState({});
  const tableRef = useRef(null);
  const template = buildGridTemplateColumns(visibleColumns, columnWidths, measuredWidths);
  const fitContainer = shouldFitContainer(visibleColumns, columnWidths);

  // Measure unsized columns once per column configuration, after the first render with data.
  const measureKey = `${visibleColumns.join('|')}#${JSON.stringify(columnWidths)}`;
  const measuredKey = useRef(null);
  const hasData = contentData.length > 0;
  useLayoutEffect(() => {
    if (!hasData || !tableRef.current || measuredKey.current === measureKey) return;
    measuredKey.current = measureKey;
    setMeasuredWidths(measureAutoColumns(tableRef.current, visibleColumns, columnWidths));
  }, [hasData, measureKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const keyId = useRef(uniqueId('mcl')).current;
  const statusRef = useRef(null);
  const scrollRef = useRef(null);
  const focusTargetIndex = useRef(null);
  const prevDataLength = useRef(contentData.length);
  const [loading, setLoading] = useState(false);

  const { dataStartIndex, dataEndIndex, isSparse } = getDataIndices(contentData);
  const firstIndex = dataStartIndex;

  const sendMessage = useCallback((message) => {
    statusRef.current?.sendMessage(message);
  }, []);

  const setFocusIndex = useCallback((index) => {
    focusTargetIndex.current = index;
  }, []);

  // Keep the latest props reachable from the debounced loader without recreating it.
  const loadMoreArgs = useRef({});
  loadMoreArgs.current = { loading, onNeedMoreData, firstIndex };

  const loadMore = useCallback((askAmount, index, direction) => {
    const { loading: isLoading, onNeedMoreData: needMore, firstIndex: first } = loadMoreArgs.current;
    if (!isLoading && needMore) {
      needMore(askAmount, index, first, direction);
      setLoading(true);
    }
  }, []);

  const debouncedLoadMore = useMemo(
    () => debounce(loadMore, 200, { trailing: true, leading: true }),
    [loadMore],
  );

  useEffect(() => () => debouncedLoadMore.cancel(), [debouncedLoadMore]);

  const handleLoadMore = useCallback((askAmount, index, direction) => {
    if (index === 0 || index === firstIndex || index % pageAmount !== 0) {
      debouncedLoadMore(askAmount, index, direction);
    } else {
      loadMore(askAmount, index, direction);
    }
  }, [debouncedLoadMore, firstIndex, loadMore, pageAmount]);

  // New data arrived: stop loading, announce growth, and restore focus after a page change.
  useEffect(() => {
    setLoading(false);
    if (prevDataLength.current && contentData.length > prevDataLength.current) {
      sendMessage(formatMessage({ id: 'stripes-components.mcl.additionalResultsLoaded' }));
    }
    prevDataLength.current = contentData.length;

    if (!isNil(focusTargetIndex.current)) {
      // empty slots only exist once sparse data has loaded; otherwise focus starts at the first row
      const targetIndex = isSparse ? focusTargetIndex.current : 0;
      const target = scrollRef.current?.querySelector(`[data-row-index="row-${targetIndex}"]`);
      if (target) {
        (getNextFocusable(target, true, true) || target).focus();
        focusTargetIndex.current = null;
      }
    }
  }, [contentData]); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-sorted or shrunken data starts over at the top; appended pages keep their scroll position.
  const prevContentData = useRef(contentData);
  useEffect(() => {
    const { changed, changeType } = dataChangedOrLess(prevContentData.current, contentData);
    if (changed && (changeType === CHANGE_DIFFERENCE || changeType === CHANGE_LESSDATA) && scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
    prevContentData.current = contentData;
  }, [contentData]);

  const handleHeaderClick = (e, name) => {
    const meta = { name, alias: columnMapping[name] || name };
    headerMetadata?.[name]?.forEach?.((prop) => {
      meta[prop] = headerMetadata[name][prop];
    });
    onHeaderClick(e, meta);
  };

  const pagingState = {
    contentData,
    pagingCanGoNext,
    pagingCanGoNextLoading,
    pagingCanGoPrevious,
    pagingCanGoPreviousLoading,
    pagingOffset,
    totalCount,
  };
  const hasOffset = typeof pagingOffset !== 'undefined';

  const getCellClass = (colIndex) => getGridCellClass(colIndex, visibleColumns.length, stickyFirstColumn, stickyLastColumn);

  const isRowSelected = (item, rowIndex) => isSelected({ item, rowIndex, criteria: selectedRow });

  const renderHeader = (col, i) => {
    const slug = col === ' ' ? i : col.replace(/\s/g, '').toLowerCase();
    const idPrefix = columnIdPrefix ? `${columnIdPrefix}-` : '';
    const isSorted = sortOrder === col || sortedColumn === col;
    const isInteractive = !!onHeaderClick && !nonInteractiveHeaders.includes(col);
    const isSortable = sortableFields.length ? sortableFields.includes(col) : isInteractive;
    const customClass = typeof getHeaderCellClass === 'function' ? getHeaderCellClass(col) : undefined;
    const label = columnMapping[col] || col;

    const content = (
      <div className={css.gridHeaderInner} data-header-inner>
        <span className={css.gridHeaderContent}>{label}</span>
        <span
          className={classnames(css.gridSortIndicatorSpace, {
            [css.gridAscending]: isSorted && sortDirection === 'ascending',
            [css.gridDescending]: isSorted && sortDirection === 'descending',
            [css.gridSortable]: showSortIndicator && isSortable && !isSorted,
          })}
          aria-hidden="true"
        />
      </div>
    );

    return (
      <div
        key={col}
        id={`${idPrefix}list-column-${slug}`}
        className={classnames(getCellClass(i), customClass, {
          [css.gridHeaderClickable]: isInteractive,
          [css.gridHeaderSorted]: isSorted,
        })}
        role="columnheader"
        aria-colindex={i + 1}
        data-col-index={i}
        aria-sort={isSorted ? sortDirection : 'none'}
      >
        {isInteractive ? (
          <div
            role="button"
            tabIndex="0"
            className={css.gridHeaderButton}
            data-test-clickable-header
            id={`${idPrefix}clickable-list-column-${slug}`}
            onClick={(e) => handleHeaderClick(e, col)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleHeaderClick(e, col); }}
            onKeyUp={(e) => { if (e.key === ' ') handleHeaderClick(e, col); }}
          >
            {content}
          </div>
        ) : content}
      </div>
    );
  };

  if (contentData.length === 0 && !loadingProp) {
    return (
      <div className={css.gridEmptyMessage} id={id ? `${id}-empty` : undefined}>
        {typeof isEmptyMessage === 'string' ? <EmptyMessage>{isEmptyMessage}</EmptyMessage> : isEmptyMessage}
      </div>
    );
  }

  return (
    <div
      className={classnames(css.gridContainer, { [css.gridContainerAutosize]: autosize })}
      style={maxHeight ? { maxHeight } : undefined}
    >
      <SRStatus ref={statusRef} />
      <div className={css.gridScrollWrapper} ref={scrollRef}>
        <div
          className={classnames(css.gridTable, { [css.gridTableFit]: fitContainer })}
          id={id}
          ref={tableRef}
          role="grid"
          aria-colcount={visibleColumns.length}
          aria-rowcount={(totalCount || contentData.length) + 1}
          style={{ '--col-template': template }}
        >
          <div className={css.gridHeaderRow} role="row" aria-rowindex={1}>
            {visibleColumns.map(renderHeader)}
          </div>
          {contentData.map((row, rowIndex) => (
            <MCLGridRow
              // eslint-disable-next-line react/no-array-index-key
              key={rowIndex}
              columnMapping={columnMapping}
              formatter={formatter}
              interactive={interactive}
              onRowClick={onRowClick}
              pureRows={pureRows}
              rowData={row}
              rowFormatter={rowFormatter}
              rowIndex={rowIndex}
              rowOffset={hasOffset ? pagingOffset : 0}
              rowProps={rowProps}
              rowUpdateKey={rowUpdater(row, rowIndex)}
              selected={!!isRowSelected(row, rowIndex)}
              selectedClass={selectedClass}
              stickyFirstColumn={stickyFirstColumn}
              stickyLastColumn={stickyLastColumn}
              visibleColumns={visibleColumns}
            />
          ))}
        </div>
      </div>
      {loadingProp && (
        <div className={css.gridContentLoadingRow}>
          <div className={css.gridContentLoading}>
            <Icon icon="spinner-ellipsis" width="35px" />
          </div>
        </div>
      )}
      {pagingType === MCLPagingTypes.PREV_NEXT && (
        <div className={css.gridPaging}>
          <PrevNextPaginationRow
            activeNext={getCanGoNext(pagingState)}
            activePrevious={getCanGoPrevious(pagingState)}
            dataEndReached={dataEndReached}
            handleLoadMore={handleLoadMore}
            id={id}
            keyId={keyId}
            loading={loading}
            loadingNext={pagingCanGoNextLoading}
            loadingPrevious={pagingCanGoPreviousLoading}
            pageAmount={pageAmount}
            pagingOffset={pagingOffset}
            rowIndex={dataEndIndex}
            sendMessage={sendMessage}
            dataStartIndex={(hasOffset ? pagingOffset : dataStartIndex) + 1}
            dataEndIndex={(hasOffset ? pagingOffset + dataEndIndex : dataEndIndex) + 1}
            hidePageIndices={hidePageIndices}
            setFocusIndex={setFocusIndex}
          />
        </div>
      )}
    </div>
  );
};

MCLGrid.propTypes = {
  autosize: PropTypes.bool,
  columnIdPrefix: PropTypes.string,
  getHeaderCellClass: PropTypes.func,
  headerMetadata: PropTypes.object,
  isEmptyMessage: PropTypes.oneOfType([PropTypes.string, PropTypes.node]),
  loading: PropTypes.bool,
  interactive: PropTypes.bool,
  isSelected: PropTypes.func,
  nonInteractiveHeaders: PropTypes.arrayOf(PropTypes.string),
  onHeaderClick: PropTypes.func,
  onRowClick: PropTypes.func,
  pureRows: PropTypes.bool,
  rowFormatter: PropTypes.func,
  rowProps: PropTypes.object,
  rowUpdater: PropTypes.func,
  selectedClass: PropTypes.string,
  selectedRow: PropTypes.object,
  showSortIndicator: PropTypes.bool,
  sortableFields: PropTypes.arrayOf(PropTypes.string),
  sortDirection: PropTypes.oneOf(['ascending', 'descending']),
  sortedColumn: PropTypes.string,
  sortOrder: PropTypes.string,
  columnMapping: PropTypes.object,
  visibleColumns: PropTypes.arrayOf(PropTypes.string).isRequired,
  columnWidths: PropTypes.object,
  contentData: PropTypes.arrayOf(PropTypes.object).isRequired,
  maxHeight: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  stickyFirstColumn: PropTypes.bool,
  stickyLastColumn: PropTypes.bool,
  dataEndReached: PropTypes.bool,
  hidePageIndices: PropTypes.bool,
  id: PropTypes.string,
  onNeedMoreData: PropTypes.func,
  pageAmount: PropTypes.number,
  pagingCanGoNext: PropTypes.bool,
  pagingCanGoNextLoading: PropTypes.bool,
  pagingCanGoPrevious: PropTypes.bool,
  pagingCanGoPreviousLoading: PropTypes.bool,
  pagingOffset: PropTypes.number,
  pagingType: PropTypes.string,
  totalCount: PropTypes.number,
};

export default MCLGrid;
