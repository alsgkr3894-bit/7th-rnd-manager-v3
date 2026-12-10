'use client';
import { SectionHubPage } from '@/components/ui/SectionHubPage';

const GROUPS = [
  {
    label: '서류',
    items: [
      {
        href: '/archive/documents',
        icon: 'doc',
        title: '서류 보관함',
        sub: 'PDF·이미지 서류를 올려 두고 다시 엽니다',
        iconBg: 'var(--accent-soft)',
        iconColor: 'var(--accent-text)',
      },
      {
        href: '/archive/channels',
        icon: 'doc',
        title: '주문채널·연락처',
        sub: '배달 플랫폼·주문 채널의 연락처와 수수료를 모아 둡니다',
        iconBg: 'var(--accent-soft)',
        iconColor: 'var(--accent-text)',
      },
    ],
  },
  {
    label: '시장 자료',
    items: [
      {
        href: '/archive/pizza-size',
        icon: 'doc',
        title: '브랜드별 피자 사이즈',
        sub: '브랜드별 S·R·L·F·P 크기를 비교합니다',
        iconBg: 'var(--accent-soft)',
        iconColor: 'var(--accent-text)',
      },
    ],
  },
  {
    label: '가격 자료',
    items: [
      {
        href: '/archive/pizza-price',
        icon: 'chart',
        title: '피자 가격 추이',
        sub: '메뉴별 L·R 판매가가 바뀐 시점을 한눈에 봅니다',
        iconBg: 'var(--accent-soft)',
        iconColor: 'var(--accent-text)',
      },
    ],
  },
];

export default function Page() {
  return (
    <SectionHubPage
      breadcrumb={['아카이브']}
      title="아카이브"
      sub="시간이 지나도 남겨 두어야 하는 자료를 보관하고 찾아봅니다."
      groups={GROUPS}
    />
  );
}
