import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import classnames from 'classnames';
import { useIntl } from 'react-intl';
import { debounce, isEqual, isNil, noop, uniqueId } from 'lodash';
import css from './MCLGrid.css';
import { MCLPagingTypes } from '../..';
import SRStatus from '../SRStatus';
import Icon from '../Icon';
import EmptyMessage from '../EmptyMessage';
import { dataChangedOrLess, initColumnsFromData, CHANGE_DIFFERENCE, CHANGE_LESSDATA } from './MCLRenderer';
import { HotKeys } from '../HotKeys';
import { getNextFocusable } from '../../util/getFocusableElements';
import PrevNextPaginationRow from './PrevNextPaginationRow';
import gridRowFormatter from './gridRowFormatter';
import MCLGridRow, { getGridCellClass } from './MCLGridRow';

/* MultiColumnList rendered with CSS grid. Column sizing is left entirely to the grid's tracks (fixed sizes,
 * percentages, minmax() and fit-content()); no cell content is measured in JavaScript.
 */

function isPercentage(value) {
  return typeof value === 'string' && value.trim().endsWith('%');
}

// A percentage in a max-content-wide table is circular and inflates the track; cqw resolves against the
// scroll wrapper (a size container) instead, so the percentage is a share of the visible width.
function toContainerUnits(percentage) {
  return `${percentage.trim().slice(0, -1)}cqw`;
}

function toTrackSize(value) {
  if (typeof value === 'number') return `${value}px`;
  if (isPercentage(value)) return toContainerUnits(value);
  return value;
}

function isHint(width) {
  return typeof width === 'object' && width !== null;
}

/* Columns without an author-given maximum are capped at an equal share of the visible width, so one long
 * value can't claim much more than its fair portion: the more columns, the narrower the cap. It is CSS
 * (cqw), so it follows the container as it resizes; it never drops below MIN_AUTO_COLUMN_CAP, and a
 * column's min-content (e.g. its header) still wins over it.
 */
export const MIN_AUTO_COLUMN_CAP = 120;

export function getAutoColumnCap(columnCount) {
  return `max(${MIN_AUTO_COLUMN_CAP}px, 100cqw / ${Math.max(columnCount, 1)})`;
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

/* No DOM-measuring - columns are sized by CSS alone.
 *  - A fixed size (e.g. '100px', 100) is the track's exact size.
 *  - A percentage is its share of the visible width, as a maximum (the column may be narrower).
 *  - A { min, max } hint is minmax(min, max); a { min } hint is capped like an unsized column, or at its min if that is higher.
 *  - A column with no columnWidths entry is fit-content(cap): as wide as its content, up to the cap (an equal
 *    share of the visible width, see getAutoColumnCap), where longer values wrap. It is never narrower than
 *    its min-content, so the header still fits.
 */

// A {min}, {max} or {min, max} hint. A hint without a max has no author limit, so its max is the same cap
// as an unsized column, or its min if that is higher.
function getHintTrack(width, cap) {
  const min = getMinSide(width);
  if (width.max !== undefined) return `minmax(${min}, ${toTrackSize(width.max)})`;
  return width.min === undefined ? `minmax(${min}, ${cap})` : `minmax(${min}, max(${min}, ${cap}))`;
}

function getUnsizedTrack(cap) {
  return `fit-content(${cap})`;
}

// Plain percentage: at most its share of the visible width (use a {min, max} hint to set a floor), but
// never narrower than its content (e.g. the header).
function getPercentageTrack(width) {
  return `minmax(min-content, ${toContainerUnits(width)})`;
}

function getTrackSize(width, cap) {
  if (width === undefined) return getUnsizedTrack(cap);
  if (isHint(width)) return getHintTrack(width, cap);
  if (isPercentage(width)) return getPercentageTrack(width);
  return toTrackSize(width);
}

export function buildGridTemplateColumns(columns, columnWidths = {}) {
  const cap = getAutoColumnCap(columns.length);
  const trackSizes = columns.map((col) => getTrackSize(columnWidths[col], cap));

  // Row/header boxes only span to the last *explicit* track line (grid-column: 1 / -1). No real column
  // stretches, so this synthetic trailing track takes any leftover container width: it has no data column
  // or cell rendered into it, and exists so that spanning row boxes (backgrounds, borders) reach the
  // container edge without changing any real column's width.
  trackSizes.push('minmax(0, 1fr)');
  return trackSizes.join(' ');
}

/* When every column has an explicit width, the tracks can be sized from the container
 * (percentages, hints and fixed sizes all resolve without looking at the content), so the grid can be
 * exactly as wide as the container and only grows beyond it when the minimum widths don't fit.
 * Otherwise (a column sized by its content) the grid is as wide as that content needs.
 */
export function shouldFitContainer(columns, columnWidths = {}) {
  return columns.every((col) => columnWidths[col] !== undefined);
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

  const lastItemMissing = !contentData.at(-1);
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
    dataEndIndex: Number.parseInt(keys.at(-1), 10),
    isSparse: keys.length !== contentData.length,
  };
}

const MCLGrid = ({
  autosize,
  columnIdPrefix,
  columnMapping = {},
  columnOverflow,
  columnWidths = {},
  containerRef,
  contentData,
  dndProvided,
  formatter,
  getCellClass: getBodyCellClass,
  getHeaderCellClass,
  getRowContainerClass,
  headerMetadata,
  headerRowClass,
  hidePageIndices,
  hotKeys,
  id,
  interactive = true,
  isEmptyMessage,
  isSelected = ({ item, criteria }) => isEqual(item, criteria),
  loading: loadingProp,
  maxHeight,
  nonInteractiveHeaders = [],
  onHeaderClick,
  onNeedMoreData,
  onScroll = noop,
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
  rowMetadata,
  rowProps,
  rowUpdater = noop,
  scrollToIndex = 0,
  selectedClass,
  selectedRow,
  showSortIndicator = false,
  sortableFields = [],
  sortDirection,
  sortedColumn,
  sortOrder,
  stickyFirstColumn,
  stickyLastColumn,
  striped = true,
  totalCount,
  visibleColumns: visibleColumnsProp,
}) => {
  const { formatMessage } = useIntl();

  // Without visibleColumns the columns come from the first item's keys, leaving out
  // anything listed in headerMetadata or rowMetadata. The key string keeps the array stable between renders.
  const derivedKeys = visibleColumnsProp ? '' : Object.keys(contentData[0] || {}).join('|');
  const visibleColumns = useMemo(
    // initColumnsFromData reads headerMetadata as a list of keys, so anything else is ignored here
    () => visibleColumnsProp || initColumnsFromData(
      contentData[0] || {},
      Array.isArray(headerMetadata) ? headerMetadata : undefined,
      rowMetadata,
    ),
    // contentData is deliberately left out of the deps: the callback only reads its first item's keys, which
    // derivedKeys already captures as a string. Depending on contentData would rebuild the columns on every
    // data change (e.g. each loaded page) and defeat the memoization.
    [visibleColumnsProp, derivedKeys, headerMetadata, rowMetadata] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const tableRef = useRef(null);
  const shortcutsRef = useRef(null);
  // the grid element is also handed to containerRef (a function or an object ref)
  const setTableRef = useCallback((el) => {
    tableRef.current = el;
    if (typeof containerRef === 'function') containerRef(el);
    else if (containerRef) containerRef.current = el;
  }, [containerRef]);

  const template = buildGridTemplateColumns(visibleColumns, columnWidths);
  const fitContainer = shouldFitContainer(visibleColumns, columnWidths);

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

  // Cleanup-only effect. The debounced function holds a pending timer outside of React,
  // so it must be cancelled on unmount (or when it is recreated) to avoid calling onNeedMoreData/setLoading late.
  useEffect(() => () => debouncedLoadMore.cancel(), [debouncedLoadMore]);

  const handleLoadMore = useCallback((askAmount, index, direction) => {
    if (index === 0 || index === firstIndex || index % pageAmount !== 0) {
      debouncedLoadMore(askAmount, index, direction);
    } else {
      loadMore(askAmount, index, direction);
    }
  }, [debouncedLoadMore, firstIndex, loadMore, pageAmount]);

  // New data arrived: stop loading, announce growth, and restore focus after a page change.
  // This must run after the commit, because focus restoration queries the DOM for rows
  // rendered from the new contentData, and the screen-reader announcement is a side effect on an external
  // system. `loading` is local state that is only reset once the parent hands us new data, which it does
  // asynchronously, so it can't be derived during render.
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
    // Only contentData is a dependency on purpose: the effect should run when new data arrives, not when
    // isSparse, sendMessage or formatMessage change identity. It reads their current values at that moment.
  }, [contentData]); // eslint-disable-line react-hooks/exhaustive-deps

  // scrollToIndex: bring that row to the top of the visible rows (just under the sticky header) whenever it
  // changes, or once the row exists (e.g. after its page has loaded). 0, the default, leaves scrolling alone.
  // It measures and mutates the scroll position of a DOM node, which is only possible
  // after layout. contentData is a dependency so it retries when the target row appears.
  useEffect(() => {
    const wrapper = scrollRef.current;
    const row = scrollToIndex > 0 ? wrapper?.querySelector(`[data-row-index="row-${scrollToIndex}"]`) : null;
    if (!wrapper || !row) return;
    const headerHeight = wrapper.querySelector('[role="row"]')?.getBoundingClientRect().height ?? 0;
    wrapper.scrollTop += row.getBoundingClientRect().top - wrapper.getBoundingClientRect().top - headerHeight;
  }, [scrollToIndex, contentData]);

  // Re-sorted or shrunken data starts over at the top; appended pages keep their scroll position.
  // Resetting scrollTop is an imperative DOM mutation that must follow the render of the
  // new rows. The previous data is held in a ref (not state) so tracking it doesn't trigger extra renders.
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
  const hasOffset = pagingOffset !== undefined;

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
          // a native button: focusable, and Enter and Space activate it as clicks
          <button
            type="button"
            className={css.gridHeaderButton}
            data-test-clickable-header
            id={`${idPrefix}clickable-list-column-${slug}`}
            onClick={(e) => handleHeaderClick(e, col)}
          >
            {content}
          </button>
        ) : content}
      </div>
    );
  };

  // getRowContainerClass receives the default class and returns the class to use
  const defaultTableClass = classnames(css.gridTable, {
    [css.gridTableFit]: fitContainer,
    [css.gridTableUnstriped]: !striped,
  });
  const tableClass = typeof getRowContainerClass === 'function'
    ? getRowContainerClass(defaultTableClass)
    : defaultTableClass;

  if (contentData.length === 0 && !loadingProp) {
    return (
      <div className={css.gridEmptyMessage} id={id ? `${id}-empty` : undefined}>
        {typeof isEmptyMessage === 'string' ? <EmptyMessage>{isEmptyMessage}</EmptyMessage> : isEmptyMessage}
      </div>
    );
  }

  const grid = (
    <div
      ref={shortcutsRef}
      className={classnames(css.gridContainer, { [css.gridContainerAutosize]: autosize })}
      style={maxHeight ? { maxHeight } : undefined}
    >
      <SRStatus ref={statusRef} />
      <div
        className={css.gridScrollWrapper}
        ref={scrollRef}
        // onScroll receives the event, then the scroll offsets
        onScroll={(e) => onScroll(e, e.currentTarget.scrollTop, e.currentTarget.scrollLeft)}
      >
        <div
          className={tableClass}
          id={id}
          ref={setTableRef}
          role="grid"
          aria-colcount={visibleColumns.length}
          aria-rowcount={(totalCount || contentData.length) + 1}
          style={{ '--col-template': template }}
        >
          <div className={classnames(css.gridHeaderRow, headerRowClass)} role="row" aria-rowindex={1}>
            {visibleColumns.map(renderHeader)}
          </div>
          {contentData.map((row, rowIndex) => (
            <MCLGridRow
              // eslint-disable-next-line react/no-array-index-key
              key={rowIndex}
              columnMapping={columnMapping}
              columnOverflow={columnOverflow}
              formatter={formatter}
              getCellClass={getBodyCellClass}
              interactive={interactive}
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
          {dndProvided?.placeholder && (
            // keeps the space of a row that is being dragged; it spans the whole grid rather than one track
            <div className={css.gridDndPlaceholder}>{dndProvided.placeholder}</div>
          )}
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

  // hotKeys.handlers run while focus is inside the grid. Their key combinations come
  // from the app's key map (context) and from hotKeys.keyMap. Without hotKeys the grid isn't wrapped at all.
  if (!hotKeys) return grid;
  return (
    <HotKeys keyMap={hotKeys.keyMap} handlers={hotKeys.handlers || {}} attach={shortcutsRef} noWrapper>
      {grid}
    </HotKeys>
  );
};

MCLGrid.propTypes = {
  autosize: PropTypes.bool,
  columnIdPrefix: PropTypes.string,
  formatter: PropTypes.object,
  getCellClass: PropTypes.func,
  getHeaderCellClass: PropTypes.func,
  getRowContainerClass: PropTypes.func,
  headerMetadata: PropTypes.oneOfType([PropTypes.object, PropTypes.arrayOf(PropTypes.string)]),
  headerRowClass: PropTypes.string,
  isEmptyMessage: PropTypes.oneOfType([PropTypes.string, PropTypes.node]),
  loading: PropTypes.bool,
  interactive: PropTypes.bool,
  isSelected: PropTypes.func,
  nonInteractiveHeaders: PropTypes.arrayOf(PropTypes.string),
  onHeaderClick: PropTypes.func,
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
  columnOverflow: PropTypes.object,
  containerRef: PropTypes.oneOfType([PropTypes.func, PropTypes.object]),
  dndProvided: PropTypes.shape({
    placeholder: PropTypes.node,
  }),
  hotKeys: PropTypes.shape({
    handlers: PropTypes.object,
    keyMap: PropTypes.object,
  }),
  onScroll: PropTypes.func,
  rowMetadata: PropTypes.arrayOf(PropTypes.string),
  scrollToIndex: PropTypes.number,
  visibleColumns: PropTypes.arrayOf(PropTypes.string),
  columnWidths: PropTypes.object,
  contentData: PropTypes.arrayOf(PropTypes.object).isRequired,
  maxHeight: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  stickyFirstColumn: PropTypes.bool,
  stickyLastColumn: PropTypes.bool,
  striped: PropTypes.bool,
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
