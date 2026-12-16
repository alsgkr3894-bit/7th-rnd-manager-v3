'use client';

import { Icon } from '@/components/icons';
import { CategoryTags } from '@/components/menu-master/MenuCategoryTags';
import { MenuRecipeCostCell } from '@/components/menu-master/MenuRecipeCostCell';
import { getMenuSubCategoryFromCode } from '@/lib/cost/menu-price';
import { isMenuNutritionLinked } from '@/lib/menu-master/readiness';

const STATUS_LABEL = { active: '활성', discontinued: '단종', test: '테스트' };
const STATUS_STYLE = {
  active: { background: 'var(--positive-soft)', color: 'var(--positive)' },
  discontinued: { background: 'var(--surface-2)', color: 'var(--text-3)' },
  test: { background: 'var(--accent-soft)', color: 'var(--accent)' },
};

export function MenuMasterTableRow({
  row,
  recipeSummary,
  isViewer,
  onEdit,
  onDelete,
  nutritionLinkedCodes,
  allergenLabel,
}) {
  const subMeta = getMenuSubCategoryFromCode(row.menuCode);
  const subLabel = subMeta
    ? `${subMeta.code} ${subMeta.label}`
    : row.subCategory || <span style={{ color: 'var(--text-4)' }}>-</span>;
  const nutritionLinked = isMenuNutritionLinked(row, nutritionLinkedCodes);
  const nutritionExempt = row.nutritionExempt === true;

  return (
    <tr
      style={{
        opacity: row.status === 'discontinued' ? 0.5 : 1,
        cursor: isViewer ? 'default' : 'pointer',
      }}
      onClick={isViewer ? undefined : () => onEdit(row)}
      title={isViewer ? undefined : '클릭하여 수정'}
    >
      <td
        style={{
          fontFamily: 'monospace',
          fontSize: 12,
          fontWeight: 700,
          color: 'var(--accent-text)',
          letterSpacing: '.5px',
        }}
      >
        {row.menuCode}
      </td>
      <td className="cell-name" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {row.photo?.data && (
          <img
            src={row.photo.data}
            alt=""
            style={{
              width: 24,
              height: 24,
              objectFit: 'cover',
              borderRadius: 5,
              flexShrink: 0,
              border: '1px solid var(--border)',
            }}
          />
        )}
        {isViewer ? (
          <div className="menu-name">
            {row.menuName}
            {row.excludeFromOrigin && (
              <span
                style={{
                  marginLeft: 6,
                  fontSize: 10,
                  fontWeight: 700,
                  padding: '1px 5px',
                  borderRadius: 3,
                  background: 'var(--warn-soft)',
                  color: 'var(--warn)',
                }}
              >
                원산지제외
              </span>
            )}
            {row.componentOnly && (
              <span
                style={{
                  marginLeft: 6,
                  fontSize: 10,
                  fontWeight: 700,
                  padding: '1px 5px',
                  borderRadius: 3,
                  background: 'var(--accent-soft)',
                  color: 'var(--accent)',
                }}
              >
                구성품 전용
              </span>
            )}
            {row.outputMenuCode && (
              <span
                title={`출력(영양성분표·알레르기·원산지)은 ${row.outputMenuCode}에 합쳐 나갑니다`}
                style={{
                  marginLeft: 6,
                  fontSize: 10,
                  fontWeight: 700,
                  padding: '1px 5px',
                  borderRadius: 3,
                  background: 'var(--accent-soft)',
                  color: 'var(--accent)',
                }}
              >
                출력→{row.outputMenuCode}
              </span>
            )}
          </div>
        ) : (
          <button
            type="button"
            className="menu-name"
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              textAlign: 'left',
              padding: 0,
              flex: 1,
              minWidth: 0,
              font: 'inherit',
              color: 'inherit',
            }}
            onClick={e => {
              e.stopPropagation();
              onEdit(row);
            }}
            title="클릭하여 수정"
          >
            {row.menuName}
            {row.excludeFromOrigin && (
              <span
                style={{
                  marginLeft: 6,
                  fontSize: 10,
                  fontWeight: 700,
                  padding: '1px 5px',
                  borderRadius: 3,
                  background: 'var(--warn-soft)',
                  color: 'var(--warn)',
                }}
              >
                원산지제외
              </span>
            )}
            {row.componentOnly && (
              <span
                style={{
                  marginLeft: 6,
                  fontSize: 10,
                  fontWeight: 700,
                  padding: '1px 5px',
                  borderRadius: 3,
                  background: 'var(--accent-soft)',
                  color: 'var(--accent)',
                }}
              >
                구성품 전용
              </span>
            )}
            {row.outputMenuCode && (
              <span
                title={`출력(영양성분표·알레르기·원산지)은 ${row.outputMenuCode}에 합쳐 나갑니다`}
                style={{
                  marginLeft: 6,
                  fontSize: 10,
                  fontWeight: 700,
                  padding: '1px 5px',
                  borderRadius: 3,
                  background: 'var(--accent-soft)',
                  color: 'var(--accent)',
                }}
              >
                출력→{row.outputMenuCode}
              </span>
            )}
          </button>
        )}
      </td>
      <td>
        <CategoryTags menuCode={row.menuCode} />
      </td>
      <td style={{ fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>{subLabel}</td>
      <td style={{ fontSize: 12, color: 'var(--text-2)' }}>
        {row.size || <span style={{ color: 'var(--text-4)' }}>단일</span>}
      </td>
      <td style={{ textAlign: 'right', fontWeight: 700, fontSize: 13 }}>
        {row.price != null ? (
          <span>
            {row.price.toLocaleString()}
            <span style={{ fontSize: 11, color: 'var(--text-4)', marginLeft: 2 }}>원</span>
          </span>
        ) : (
          <span style={{ color: 'var(--text-4)', fontWeight: 400 }}>—</span>
        )}
      </td>
      <td>
        <MenuRecipeCostCell summary={recipeSummary} />
      </td>
      <td
        style={{
          fontSize: 11,
          lineHeight: 1.4,
          color:
            allergenLabel && allergenLabel !== '—' && allergenLabel !== '레시피 없음'
              ? 'var(--text-2)'
              : 'var(--text-4)',
          whiteSpace: 'normal',
          wordBreak: 'keep-all',
        }}
      >
        {allergenLabel}
      </td>
      <td>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
          <span
            style={{
              padding: '2px 8px',
              borderRadius: 6,
              fontSize: 11,
              fontWeight: 600,
              ...STATUS_STYLE[row.status],
            }}
          >
            {STATUS_LABEL[row.status] || row.status}
          </span>
          {row.status === 'discontinued' &&
            (row.discontinuedAt ? (
              <span style={{ fontSize: 10, color: 'var(--text-3)' }}>{row.discontinuedAt}</span>
            ) : (
              <span
                title="단종일을 등록하면 판매량 보고서에서 단종일 이후 판매를 점검합니다"
                style={{ fontSize: 10, fontWeight: 600, color: 'var(--warn)' }}
              >
                단종일 미등록
              </span>
            ))}
          <span
            style={{
              padding: '1px 6px',
              borderRadius: 6,
              fontSize: 10,
              fontWeight: 600,
              ...(nutritionExempt
                ? { background: 'var(--bg-subtle, var(--divider))', color: 'var(--text-3)' }
                : nutritionLinked
                  ? { background: 'var(--positive-soft)', color: 'var(--positive)' }
                  : { background: 'var(--warn-soft)', color: 'var(--warn)' }),
            }}
            title={
              nutritionExempt
                ? '영양성분 표기대상 아님 (소스·피클 등)'
                : nutritionLinked
                  ? '영양성분 데이터 연동됨'
                  : '영양성분 데이터 미입력'
            }
          >
            {nutritionExempt ? '영양 표기대상 아님' : `영양 ${nutritionLinked ? '연동' : '누락'}`}
          </span>
        </div>
      </td>
      <td
        style={{
          textAlign: 'right',
          display: 'flex',
          gap: 4,
          justifyContent: 'flex-end',
        }}
      >
        <button
          aria-label="메뉴 수정"
          className="btn sm ghost"
          onClick={e => {
            e.stopPropagation();
            onEdit(row);
          }}
          disabled={isViewer}
        >
          <Icon.edit style={{ width: 13, height: 13 }} />
        </button>
        <button
          className="btn sm ghost"
          onClick={e => {
            e.stopPropagation();
            onDelete(row);
          }}
          style={{ color: 'var(--negative)' }}
          title="삭제"
          disabled={isViewer}
        >
          <Icon.trash style={{ width: 13, height: 13 }} />
        </button>
      </td>
    </tr>
  );
}
