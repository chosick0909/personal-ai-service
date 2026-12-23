import { historyThumbnail } from './lib/toolHistoryApi'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import AppLayout from './components/AppLayout'
import ChatPanel from './components/ChatPanel'
import Editor from './components/Editor'
import ResultCards from './components/ResultCards'
import SettingsPage from './components/SettingsPage'
import Sidebar from './components/Sidebar'
import UploadSection from './components/UploadSection'
import VersionModal from './components/VersionModal'
import { FabricBackgroundOverlay } from './components/FabricBackground'
import { getAuthPersistMode, setAuthPersistMode, supabase } from './lib/supabase'
import { loadAccountProfile } from './lib/accountApi'
import { analyzeThumbnailImage, generateCaptionDraft, generateThumbnailTitles, loadCaptionCategoryRule } from './lib/toolApi'
import { getCaptionStrategyRule } from './lib/captionStrategyRules'
import { downloadScriptPdf } from './lib/scriptApi'
import {
  consumePostAuthRedirectPath,
  getAuthRedirectUrl,
  getPostAuthRedirectPath,
  setPostAuthRedirectPath,
} from './lib/authRedirect'
import './brand.css'
import LandingScreen from './screens/LandingScreen'
import CreatorAccessGate from './components/CreatorAccessGate'
import MemberProfileGate from './components/MemberProfileGate'
import { memberProfileKnown } from './lib/memberProfile'
import { FABRIC_DARK_BACKGROUND } from './styles/fabricBackground'
import { AppStateProvider, useAppState } from './store/AppState'
import { isCreatorStudioPath } from './lib/creatorRoutes'
const CreatorTools = lazy(() => import('./components/CreatorTools'))
const CreatorToolsDemo = lazy(() => import('./components/CreatorToolsDemo'))
const ProfileMaker = lazy(() => import('./profile/ProfileMaker'))
const CreatorStudio2 = lazy(() => import('./studio/StudioApp'))

const TRAIT_LABELS = {
  logic: '논리형',
  structure: '구조형',
  trust: '신뢰형',
  experience: '경험형',
  emotion: '감성형',
  expression: '표현형',
  direct: '직설형',
  entertainment: '재미형',
  monetization: '수익지향형',
}

const RECOMMEND_QUESTIONS = [
  {
    id: 'q1',
    step: 'Q1',
    title: '사람들이 당신 콘텐츠를 보고 가장 먼저 느꼈으면 하는 건 뭔가요?',
    subtitle: '첫인상에서 무엇을 가져가게 할지 고르는 질문입니다.',
    options: [
      {
        id: 'q1-a',
        label: 'A',
        title: '유용하다',
        description: '정리된 정보와 실전 팁을 준다',
        traits: { logic: 2, structure: 2, trust: 1 },
      },
      {
        id: 'q1-b',
        label: 'B',
        title: '재밌다',
        description: '표현력과 감정선이 먼저 살아난다',
        traits: { emotion: 2, expression: 2, entertainment: 1 },
      },
      {
        id: 'q1-c',
        label: 'C',
        title: '믿음 간다',
        description: '경험과 검증된 기준이 느껴진다',
        traits: { trust: 2, experience: 2, monetization: 1 },
      },
    ],
  },
  {
    id: 'q2',
    step: 'Q2',
    title: '말할 때 본인 스타일에 가장 가까운 쪽은 무엇인가요?',
    subtitle: '전달 방식의 기본 톤을 확인합니다.',
    options: [
      {
        id: 'q2-a',
        label: 'A',
        title: '차분하게 구조적으로',
        description: '순서대로 설명하는 게 편하다',
        traits: { logic: 2, structure: 2 },
      },
      {
        id: 'q2-b',
        label: 'B',
        title: '공감되게 부드럽게',
        description: '상황과 감정을 먼저 건드린다',
        traits: { emotion: 2, trust: 1, expression: 1 },
      },
      {
        id: 'q2-c',
        label: 'C',
        title: '짧고 직설적으로',
        description: '핵심만 빠르게 던지는 편이다',
        traits: { direct: 2, monetization: 1, entertainment: 1 },
      },
    ],
  },
  {
    id: 'q3',
    step: 'Q3',
    title: '지속적으로 만들기 가장 쉬운 소재는 어떤 쪽인가요?',
    subtitle: '콘텐츠 지속 가능성을 보는 질문입니다.',
    options: [
      {
        id: 'q3-a',
        label: 'A',
        title: '내 경험/후기',
        description: '써본 것, 겪은 것, 비교한 것',
        traits: { experience: 2, trust: 1, expression: 1 },
      },
      {
        id: 'q3-b',
        label: 'B',
        title: '정보 정리/분석',
        description: '자료 보고 핵심 뽑는 게 편하다',
        traits: { logic: 2, structure: 1, trust: 1 },
      },
      {
        id: 'q3-c',
        label: 'C',
        title: '반응/캐릭터/밈',
        description: '표현하고 살리는 게 편하다',
        traits: { entertainment: 2, expression: 2, emotion: 1 },
      },
    ],
  },
  {
    id: 'q4',
    step: 'Q4',
    title: '가장 빨리 수익으로 연결하고 싶은 방식은 무엇인가요?',
    subtitle: '수익화 선호를 직접 반영합니다.',
    options: [
      {
        id: 'q4-a',
        label: 'A',
        title: '제품/서비스 추천',
        description: '리뷰나 비교를 통해 구매 전환',
        traits: { monetization: 2, trust: 2, experience: 1 },
      },
      {
        id: 'q4-b',
        label: 'B',
        title: '전문성 기반 리드 확보',
        description: '노하우로 상담/강의/브랜드 연결',
        traits: { logic: 2, structure: 2, monetization: 1 },
      },
      {
        id: 'q4-c',
        label: 'C',
        title: '대중 노출과 팬층',
        description: '도달을 키우고 이후 광고/콜라보 연결',
        traits: { entertainment: 2, emotion: 1, expression: 2 },
      },
    ],
  },
  {
    id: 'q5',
    step: 'Q5',
    title: '사람들이 당신에게 자주 묻는 건 어떤 쪽인가요?',
    subtitle: '이미 시장이 당신에게 기대하는 역할을 확인합니다.',
    options: [
      {
        id: 'q5-a',
        label: 'A',
        title: '이거 사도 돼?',
        description: '구매 판단, 비교, 후기',
        traits: { trust: 2, experience: 2, monetization: 1 },
      },
      {
        id: 'q5-b',
        label: 'B',
        title: '어떻게 해야 돼?',
        description: '방법, 전략, 루틴, 구조',
        traits: { logic: 2, structure: 2, trust: 1 },
      },
      {
        id: 'q5-c',
        label: 'C',
        title: '너 진짜 말 재밌게 한다',
        description: '표현력, 감정선, 캐릭터성',
        traits: { expression: 2, entertainment: 2, emotion: 1 },
      },
    ],
  },
  {
    id: 'q6',
    step: 'Q6',
    title: '콘텐츠를 만들 때 가장 자신 있는 생산 방식은 무엇인가요?',
    subtitle: '실행 속도와 지속성에 직접 영향을 주는 질문입니다.',
    options: [
      {
        id: 'q6-a',
        label: 'A',
        title: '제품/서비스 직접 써보고 비교',
        description: '실사용 기반으로 설명이 가능하다',
        traits: { experience: 2, trust: 2, monetization: 1 },
      },
      {
        id: 'q6-b',
        label: 'B',
        title: '정보를 체계적으로 재구성',
        description: '복잡한 걸 쉽게 정리하는 편이다',
        traits: { logic: 2, structure: 2, trust: 1 },
      },
      {
        id: 'q6-c',
        label: 'C',
        title: '감정/캐릭터 기반으로 풀어내기',
        description: '공감과 몰입을 만드는 데 강하다',
        traits: { emotion: 2, expression: 2, entertainment: 1 },
      },
    ],
  },
  {
    id: 'q7',
    step: 'Q7',
    title: '당장 3개월 안에 가장 중요한 목표는 무엇인가요?',
    subtitle: '단기 전략을 결정하는 핵심 변수입니다.',
    options: [
      {
        id: 'q7-a',
        label: 'A',
        title: '바로 매출 연결',
        description: '제휴/협찬/추천 수익을 빠르게 만들고 싶다',
        traits: { monetization: 3, trust: 1, experience: 1, direct: 1 },
      },
      {
        id: 'q7-b',
        label: 'B',
        title: '전문가 포지션 확보',
        description: '브랜드 신뢰와 고단가 구조를 만들고 싶다',
        traits: { logic: 2, structure: 2, trust: 2, monetization: 1 },
      },
      {
        id: 'q7-c',
        label: 'C',
        title: '도달과 팬덤 확장',
        description: '조회수와 반응을 크게 키우고 싶다',
        traits: { entertainment: 2, expression: 2, emotion: 1 },
      },
    ],
  },
  {
    id: 'q8',
    step: 'Q8',
    title: '어떤 방식의 오프닝을 만들 때 가장 손에 익나요?',
    subtitle: '초반 이탈률을 줄이는 시작 방식 관련 질문입니다.',
    options: [
      {
        id: 'q8-a',
        label: 'A',
        title: '문제 제기형',
        description: '실수/손해 포인트를 먼저 던진다',
        traits: { direct: 2, monetization: 1, trust: 1 },
      },
      {
        id: 'q8-b',
        label: 'B',
        title: '설명 정리형',
        description: '핵심 개념을 순서대로 풀어준다',
        traits: { logic: 2, structure: 2 },
      },
      {
        id: 'q8-c',
        label: 'C',
        title: '감정 공감형',
        description: '상황 공감으로 시청자를 끌어들인다',
        traits: { emotion: 2, expression: 1, entertainment: 1 },
      },
    ],
  },
  {
    id: 'q9',
    step: 'Q9',
    title: '카메라 앞에서 가장 편한 모습은 무엇인가요?',
    subtitle: '촬영 난이도와 지속성을 결정하는 질문입니다.',
    options: [
      {
        id: 'q9-a',
        label: 'A',
        title: '제품/화면 보여주며 설명',
        description: '객관적 근거를 같이 제시하는 편',
        traits: { trust: 2, experience: 2, logic: 1 },
      },
      {
        id: 'q9-b',
        label: 'B',
        title: '화이트보드/자막 중심 설명',
        description: '구조화된 정보 전달이 편하다',
        traits: { structure: 2, logic: 2, trust: 1 },
      },
      {
        id: 'q9-c',
        label: 'C',
        title: '표정/말맛 중심 진행',
        description: '캐릭터와 몰입감으로 끌고 간다',
        traits: { expression: 2, entertainment: 2, emotion: 1 },
      },
    ],
  },
  {
    id: 'q10',
    step: 'Q10',
    title: '댓글에서 어떤 반응이 가장 많이 달리길 원하나요?',
    subtitle: '콘텐츠 KPI 우선순위에 대한 질문입니다.',
    options: [
      {
        id: 'q10-a',
        label: 'A',
        title: '“이거 사볼게요”',
        description: '행동/구매 전환 반응',
        traits: { monetization: 3, trust: 1, experience: 1 },
      },
      {
        id: 'q10-b',
        label: 'B',
        title: '“설명 진짜 명확하네요”',
        description: '전문성/구조 인정 반응',
        traits: { logic: 2, structure: 2, trust: 1 },
      },
      {
        id: 'q10-c',
        label: 'C',
        title: '“너무 공감돼요”',
        description: '감정/몰입 반응',
        traits: { emotion: 2, expression: 1, entertainment: 1 },
      },
    ],
  },
  {
    id: 'q11',
    step: 'Q11',
    title: '현재 보유한 자산 중 가장 강한 것은 무엇인가요?',
    subtitle: '초기 성장에 바로 활용 가능한 자산을 평가합니다.',
    options: [
      {
        id: 'q11-a',
        label: 'A',
        title: '실사용 경험 데이터',
        description: '비교/리뷰 가능한 기록이 많다',
        traits: { experience: 2, trust: 2, monetization: 1 },
      },
      {
        id: 'q11-b',
        label: 'B',
        title: '전문 지식/노하우',
        description: '체계적으로 설명 가능한 역량이 있다',
        traits: { logic: 2, structure: 2, trust: 1 },
      },
      {
        id: 'q11-c',
        label: 'C',
        title: '개인 스토리/캐릭터',
        description: '차별화된 서사가 있다',
        traits: { emotion: 2, expression: 2, entertainment: 1 },
      },
    ],
  },
  {
    id: 'q12',
    step: 'Q12',
    title: '초기 30개 콘텐츠 전략으로 가장 끌리는 건 무엇인가요?',
    subtitle: '운영 전략과 포지셔닝을 최종 확인합니다.',
    options: [
      {
        id: 'q12-a',
        label: 'A',
        title: '리뷰 시리즈 고정',
        description: '한 카테고리 제품군을 반복 비교',
        traits: { monetization: 2, experience: 2, trust: 2 },
      },
      {
        id: 'q12-b',
        label: 'B',
        title: '정보 아카이브 구축',
        description: '주제별로 체계적 가이드 제작',
        traits: { structure: 2, logic: 2, trust: 1 },
      },
      {
        id: 'q12-c',
        label: 'C',
        title: '캐릭터형 에피소드',
        description: '공감형 에피소드로 팬덤 확보',
        traits: { entertainment: 2, expression: 2, emotion: 1 },
      },
    ],
  },
]

const CATEGORY_LIBRARY = [
  {
    id: 'review-recommend',
    name: '리뷰/추천형',
    marketGrowth: 34,
    conversionRate: 4.8,
    competition: 62,
    monetizationSpeed: 82,
    summary: '구매 전환과 협찬 연결이 가장 빠른 현실형 카테고리',
    monetizationWays: ['협찬', '제휴 링크', '쿠팡파트너스'],
    contentTopics: ['가정제품 리뷰', '뷰티 제품', '전자기기', '생활 꿀템'],
    strengths: ['진입 쉬움', '돈 연결 빠름'],
    cautions: ['경쟁 많음'],
    traits: { experience: 3, trust: 3, monetization: 3, logic: 1, direct: 1 },
  },
  {
    id: 'expert-info',
    name: '전문 정보형',
    marketGrowth: 29,
    conversionRate: 3.9,
    competition: 58,
    monetizationSpeed: 74,
    summary: '신뢰 기반으로 고단가 상품을 만들기 좋은 카테고리',
    monetizationWays: ['강의', '컨설팅', '전자책'],
    contentTopics: ['자기계발', '마케팅', 'AI 정보', '재테크'],
    strengths: ['단가 높음', '팬 생김'],
    cautions: ['신뢰 쌓는 시간 필요'],
    traits: { logic: 3, structure: 3, trust: 2, monetization: 2 },
  },
  {
    id: 'personal-brand',
    name: '개인 브랜딩형',
    marketGrowth: 33,
    conversionRate: 3.1,
    competition: 52,
    monetizationSpeed: 63,
    summary: '스토리 기반 팬덤을 만들고 장기 성장하기 좋은 카테고리',
    monetizationWays: ['브랜딩 협업', '광고', '자체 상품'],
    contentTopics: ['창업 과정', '일상 공유', '성장 스토리'],
    strengths: ['팬덤 강함', '장기적으로 큼'],
    cautions: ['초반 수익 느림'],
    traits: { emotion: 3, experience: 2, trust: 2, expression: 2, structure: 1 },
  },
  {
    id: 'entertainment-emotion',
    name: '엔터/감성형',
    marketGrowth: 41,
    conversionRate: 2.4,
    competition: 77,
    monetizationSpeed: 59,
    summary: '도달/조회수는 유리하지만 수익 구조를 같이 설계해야 하는 카테고리',
    monetizationWays: ['광고', '협찬'],
    contentTopics: ['유머', '공감 콘텐츠', '짧은 상황극'],
    strengths: ['조회수 잘 터짐'],
    cautions: ['수익 연결 약함'],
    traits: { entertainment: 3, expression: 3, emotion: 2, direct: 1 },
  },
]

const TRENDING_NICHES = [
  { id: 'beauty', name: '뷰티', traits: { experience: 2, trust: 2, monetization: 2 } },
  { id: 'diet-health', name: '다이어트/건강', traits: { trust: 2, logic: 1, monetization: 2 } },
  { id: 'pets', name: '반려동물', traits: { emotion: 2, trust: 1, expression: 1 } },
  { id: 'parenting', name: '육아 상품 정보제공', traits: { trust: 2, experience: 2, monetization: 1 } },
  { id: 'fashion', name: '패션 리뷰', traits: { expression: 2, experience: 2, monetization: 1 } },
  { id: 'self-dev', name: '자기계발 설명', traits: { logic: 2, structure: 2, trust: 1 } },
  { id: 'ai-auto', name: 'AI/자동화 정보제공', traits: { logic: 2, structure: 2, monetization: 1 } },
  { id: 'side-income', name: '부업/투자 정보제공', traits: { trust: 2, logic: 1, monetization: 2 } },
]

function scoreRecommendation(answers) {
  const traitTotals = answers.reduce((acc, answer) => {
    Object.entries(answer.traits).forEach(([trait, value]) => {
      acc[trait] = (acc[trait] || 0) + value
    })
    return acc
  }, {})

  const categories = CATEGORY_LIBRARY.map((category) => {
    const traitScore = Object.entries(category.traits).reduce((sum, [trait, weight]) => {
      return sum + (traitTotals[trait] || 0) * weight
    }, 0)

    const dataScore =
      category.marketGrowth * 0.25 +
      category.conversionRate * 5 +
      category.monetizationSpeed * 0.3 -
      category.competition * 0.12

    const totalScore = Math.round(traitScore * 2.1 + dataScore)

    return {
      ...category,
      traitScore,
      dataScore: Math.round(dataScore),
      totalScore,
    }
  }).sort((a, b) => b.totalScore - a.totalScore)

  const trendingNiches = TRENDING_NICHES.map((niche) => {
    const fitScore = Object.entries(niche.traits).reduce((sum, [trait, weight]) => {
      return sum + (traitTotals[trait] || 0) * weight
    }, 0)

    return {
      ...niche,
      fitScore,
    }
  })
    .sort((a, b) => b.fitScore - a.fitScore)
    .slice(0, 6)

  return {
    traitTotals,
    categories,
    topCategory: categories[0],
    secondaryCategory: categories[1],
    tertiaryCategory: categories[2],
    trendingNiches,
  }
}

function RecommendScreen() {
  const [currentIndex, setCurrentIndex] = useState(0)
  const [answers, setAnswers] = useState([])

  const currentQuestion = RECOMMEND_QUESTIONS[currentIndex]
  const isCompleted = currentIndex >= RECOMMEND_QUESTIONS.length

  const result = useMemo(() => {
    if (!isCompleted) {
      return null
    }
    return scoreRecommendation(answers)
  }, [answers, isCompleted])

  const dominantTraits = useMemo(() => {
    if (!result) {
      return []
    }

    return Object.entries(result.traitTotals)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
  }, [result])

  const handleOptionClick = (option) => {
    setAnswers((prev) => [...prev, option])
    setCurrentIndex((prev) => prev + 1)
  }

  const handleRestart = () => {
    setAnswers([])
    setCurrentIndex(0)
  }

  return (
    <main
      className="hk-brand min-h-screen bg-[#0B0D12] px-6 py-10 text-[#F3F4F6]"
      style={{
        fontFamily: 'Pretendard, "Noto Sans KR", "Apple SD Gothic Neo", sans-serif',
        backgroundImage:
          'radial-gradient(circle at 15% 15%, rgba(148,163,184,0.16) 0%, rgba(148,163,184,0) 28%), radial-gradient(circle at 85% 18%, rgba(71,85,105,0.18) 0%, rgba(71,85,105,0) 28%), linear-gradient(180deg, #0B0D12 0%, #0F1219 100%)',
      }}
    >
      <div className="mx-auto max-w-[1080px]">
        <div className="flex items-center justify-between">
          <a href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-[#D1D5DB]">
            <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4">
              <path d="M11.67 4.17 5.84 10l5.83 5.83" fill="none" stroke="currentColor" strokeWidth="1.67" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            홈으로
          </a>
          <div className="inline-flex rounded-full border border-[#374151] bg-[#12151D] px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#E5E7EB]">
            Content Fit Diagnosis
          </div>
        </div>

        {!isCompleted ? (
          <section className="mt-12 grid gap-8 lg:grid-cols-[0.78fr_1.22fr]">
            <aside className="rounded-[32px] border border-[#2F3543] bg-[#12151D]/95 p-8 shadow-[0_18px_50px_rgba(0,0,0,0.35)] backdrop-blur-xl">
              <div className="text-sm font-semibold text-[#CBD5E1]">
                {currentQuestion.step} / Q{RECOMMEND_QUESTIONS.length}
              </div>
              <h1 className="mt-4 text-[34px] font-bold leading-[1.2] tracking-[-0.03em] text-[#F8FAFC]">
                내 콘텐츠 방향 추천받기
              </h1>
              <p className="mt-4 text-sm leading-7 text-[#9CA3AF]">
                객관식 답변만으로 성향을 점수화하고, 콘텐츠 카테고리와 시장 지표를 함께 매칭합니다.
              </p>

              <div className="mt-8">
                <div className="flex items-center justify-between text-xs font-semibold text-[#9CA3AF]">
                  <span>진행률</span>
                  <span>{Math.round((currentIndex / RECOMMEND_QUESTIONS.length) * 100)}%</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#1E2432]">
                  <div
                    className="h-full rounded-full bg-[linear-gradient(90deg,#CBD5E1_0%,#F8FAFC_100%)] transition-all duration-300"
                    style={{ width: `${(currentIndex / RECOMMEND_QUESTIONS.length) * 100}%` }}
                  />
                </div>
              </div>

              <div className="mt-10 grid gap-3">
                {RECOMMEND_QUESTIONS.map((question, index) => (
                  <div
                    key={question.id}
                    className={`rounded-2xl border px-4 py-3 text-sm ${
                      index < currentIndex
                        ? 'border-[#374151] bg-[#1F2937] text-[#E5E7EB]'
                        : index === currentIndex
                          ? 'border-[#CBD5E1] bg-[#171B24] text-[#F8FAFC]'
                          : 'border-[#2F3543] bg-[#12151D] text-[#9CA3AF]'
                    }`}
                  >
                    {question.step}. {question.title}
                  </div>
                ))}
              </div>
            </aside>

            <section className="rounded-[32px] border border-[#2F3543] bg-[#12151D] p-8 shadow-[0_18px_50px_rgba(0,0,0,0.38)]">
              <div className="inline-flex rounded-full border border-[#374151] bg-[#171B24] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D1D5DB]">
                {currentQuestion.step}
              </div>
              <h2 className="mt-5 text-[34px] font-bold leading-[1.24] tracking-[-0.03em] text-[#F8FAFC]">
                {currentQuestion.title}
              </h2>
              <p className="mt-3 text-base leading-7 text-[#9CA3AF]">{currentQuestion.subtitle}</p>

              <div className="mt-8 grid gap-4">
                {currentQuestion.options.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => handleOptionClick(option)}
                    className="group rounded-[24px] border border-[#2F3543] bg-[#171B24] p-5 text-left transition hover:-translate-y-0.5 hover:border-[#94A3B8] hover:bg-[#1D2330] hover:shadow-[0_16px_30px_rgba(0,0,0,0.36)]"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <div className="flex items-center gap-3">
                          <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#1E2432] text-sm font-bold text-[#E5E7EB]">
                            {option.label}
                          </span>
                          <h3 className="text-[22px] font-bold tracking-[-0.02em] text-[#F8FAFC]">
                            {option.title}
                          </h3>
                        </div>
                        <p className="mt-3 text-sm leading-6 text-[#9CA3AF]">{option.description}</p>
                      </div>
                      <svg viewBox="0 0 20 20" aria-hidden="true" className="mt-1 h-5 w-5 shrink-0 text-[#94A3B8] transition group-hover:text-[#E2E8F0]">
                        <path d="M7.5 4.17 13.33 10 7.5 15.83" fill="none" stroke="currentColor" strokeWidth="1.67" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          </section>
        ) : (
          <section className="mt-12 grid gap-8">
            <div className="rounded-[36px] border border-[#2F3543] bg-[#12151D] p-8 shadow-[0_18px_50px_rgba(0,0,0,0.38)] md:p-10">
              <div className="inline-flex rounded-full border border-[#374151] bg-[#171B24] px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D1D5DB]">
                Recommendation Result
              </div>
              <h1 className="mt-5 text-[42px] font-bold leading-[1.15] tracking-[-0.03em] text-[#F8FAFC]">
                {result.topCategory.name}이 가장 유리합니다
              </h1>
              <p className="mt-4 max-w-[760px] text-base leading-8 text-[#9CA3AF]">
                답변 패턴을 가중치 점수로 환산한 결과, 현재 성향과 수익화 조건에 가장 잘 맞는 카테고리는
                {' '}
                <span className="font-semibold text-[#F8FAFC]">{result.topCategory.name}</span>
                {' '}
                입니다.
              </p>

              <div className="mt-8 grid gap-4 md:grid-cols-4">
                <div className="rounded-[20px] border border-[#2F3543] bg-[#171B24] p-5">
                  <div className="text-sm font-semibold text-[#CBD5E1]">시장 성장률</div>
                  <div className="mt-2 text-[32px] font-bold text-[#F8FAFC]">{result.topCategory.marketGrowth}%</div>
                </div>
                <div className="rounded-[20px] border border-[#2F3543] bg-[#171B24] p-5">
                  <div className="text-sm font-semibold text-[#CBD5E1]">예상 전환율</div>
                  <div className="mt-2 text-[32px] font-bold text-[#F8FAFC]">{result.topCategory.conversionRate}%</div>
                </div>
                <div className="rounded-[20px] border border-[#2F3543] bg-[#171B24] p-5">
                  <div className="text-sm font-semibold text-[#CBD5E1]">경쟁도</div>
                  <div className="mt-2 text-[32px] font-bold text-[#F8FAFC]">{result.topCategory.competition}</div>
                </div>
                <div className="rounded-[20px] border border-[#2F3543] bg-[#171B24] p-5">
                  <div className="text-sm font-semibold text-[#CBD5E1]">수익화 속도</div>
                  <div className="mt-2 text-[32px] font-bold text-[#F8FAFC]">{result.topCategory.monetizationSpeed}</div>
                </div>
              </div>
            </div>

            <div className="grid gap-8 lg:grid-cols-[0.95fr_1.05fr]">
              <article className="rounded-[32px] border border-[#2F3543] bg-[#12151D] p-8 shadow-[0_18px_50px_rgba(0,0,0,0.32)]">
                <div className="text-sm font-semibold uppercase tracking-[0.16em] text-[#CBD5E1]">1. 사용자 성향 분석</div>
                <h2 className="mt-4 text-[28px] font-bold tracking-[-0.03em] text-[#F8FAFC]">선택 결과 기반 성향</h2>
                <div className="mt-6 grid gap-3">
                  {dominantTraits.map(([trait, score]) => (
                    <div key={trait} className="rounded-2xl border border-[#2F3543] bg-[#171B24] px-4 py-4">
                      <div className="flex items-center justify-between gap-4">
                        <div className="text-sm font-semibold text-[#F8FAFC]">{trait}</div>
                        <div className="text-sm font-bold text-[#E5E7EB]">{score}점</div>
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#1E2432]">
                        <div
                          className="h-full rounded-full bg-[linear-gradient(90deg,#CBD5E1_0%,#F8FAFC_100%)]"
                          style={{ width: `${Math.min(score * 14, 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                <p className="mt-6 text-sm leading-7 text-[#9CA3AF]">
                  현재 응답 패턴은
                  {' '}
                  <span className="font-semibold text-[#F8FAFC]">
                    {dominantTraits.map(([trait]) => TRAIT_LABELS[trait] || trait).join(', ')}
                  </span>
                  {' '}
                  성향이 강하게 나타났습니다. 즉, 단순한 흥미보다
                  {' '}
                  <span className="font-semibold text-[#F8FAFC]">신뢰 가능한 전달력과 수익 연결성</span>
                  이 더 유리한 구조입니다.
                </p>
              </article>

              <article className="rounded-[32px] border border-[#2F3543] bg-[#12151D] p-8 shadow-[0_18px_50px_rgba(0,0,0,0.32)]">
                <div className="text-sm font-semibold uppercase tracking-[0.16em] text-[#CBD5E1]">2. 데이터 기반 추천</div>
                <h2 className="mt-4 text-[28px] font-bold tracking-[-0.03em] text-[#F8FAFC]">왜 이 카테고리인가</h2>
                <div className="mt-6 space-y-4">
                  {[result.topCategory, result.secondaryCategory, result.tertiaryCategory].map((category, index) => (
                    <div
                      key={category.id}
                      className={`rounded-[24px] border p-5 ${
                        index === 0
                          ? 'border-[#94A3B8] bg-[#1D2330]'
                          : 'border-[#2F3543] bg-[#171B24]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-semibold text-[#CBD5E1]">#{index + 1} 추천</div>
                          <div className="mt-1 text-[24px] font-bold text-[#F8FAFC]">{category.name}</div>
                        </div>
                        <div className="rounded-full border border-[#374151] bg-[#12151D] px-4 py-2 text-sm font-bold text-[#F8FAFC]">
                          총점 {category.totalScore}
                        </div>
                      </div>
                      <p className="mt-3 text-sm leading-6 text-[#9CA3AF]">{category.summary}</p>
                      <div className="mt-4 grid gap-3 md:grid-cols-2">
                        <div className="rounded-xl border border-[#2F3543] bg-[#12151D] px-3 py-3">
                          <div className="text-xs font-semibold text-[#9CA3AF]">수익 방식</div>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {category.monetizationWays.map((item) => (
                              <span
                                key={`${category.id}-mon-${item}`}
                                className="rounded-full border border-[#374151] bg-[#171B24] px-2 py-1 text-xs font-medium text-[#CBD5E1]"
                              >
                                {item}
                              </span>
                            ))}
                          </div>
                        </div>
                        <div className="rounded-xl border border-[#2F3543] bg-[#12151D] px-3 py-3">
                          <div className="text-xs font-semibold text-[#9CA3AF]">콘텐츠</div>
                          <div className="mt-2 flex flex-wrap gap-2">
                            {category.contentTopics.map((item) => (
                              <span
                                key={`${category.id}-topic-${item}`}
                                className="rounded-full border border-[#374151] bg-[#171B24] px-2 py-1 text-xs font-medium text-[#CBD5E1]"
                              >
                                {item}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                      <div className="mt-3 grid gap-2 md:grid-cols-2">
                        <div className="rounded-xl border border-[#2F3543] bg-[#171B24] px-3 py-3 text-xs text-[#CBD5E1]">
                          <span className="font-semibold">장점</span>
                          <div className="mt-1">{category.strengths.join(' / ')}</div>
                        </div>
                        <div className="rounded-xl border border-[#2F3543] bg-[#171B24] px-3 py-3 text-xs text-[#CBD5E1]">
                          <span className="font-semibold">단점</span>
                          <div className="mt-1">{category.cautions.join(' / ')}</div>
                        </div>
                      </div>
                      <div className="mt-4 grid grid-cols-2 gap-3 text-sm text-[#CBD5E1] md:grid-cols-4">
                        <div className="rounded-xl border border-[#2F3543] bg-[#12151D] px-3 py-3">성장률 {category.marketGrowth}%</div>
                        <div className="rounded-xl border border-[#2F3543] bg-[#12151D] px-3 py-3">전환율 {category.conversionRate}%</div>
                        <div className="rounded-xl border border-[#2F3543] bg-[#12151D] px-3 py-3">경쟁도 {category.competition}</div>
                        <div className="rounded-xl border border-[#2F3543] bg-[#12151D] px-3 py-3">수익화 {category.monetizationSpeed}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </article>
            </div>

            <div className="rounded-[32px] border border-[#2F3543] bg-[#12151D] p-8 shadow-[0_18px_50px_rgba(0,0,0,0.32)]">
              <div className="text-sm font-semibold uppercase tracking-[0.16em] text-[#CBD5E1]">3. 최종 해석</div>
              <h2 className="mt-4 text-[28px] font-bold tracking-[-0.03em] text-[#F8FAFC]">추천 결론</h2>
              <p className="mt-4 text-base leading-8 text-[#CBD5E1]">
                현재 성향은
                {' '}
                <span className="font-semibold text-[#F8FAFC]">{result.topCategory.name}</span>
                {' '}
                과 가장 강하게 맞물립니다. 시장 성장률
                {' '}
                <span className="font-semibold text-[#F8FAFC]">{result.topCategory.marketGrowth}%</span>
                ,
                예상 전환율
                {' '}
                <span className="font-semibold text-[#F8FAFC]">{result.topCategory.conversionRate}%</span>
                ,
                수익화 속도 지표
                {' '}
                <span className="font-semibold text-[#F8FAFC]">{result.topCategory.monetizationSpeed}</span>
                를 기준으로 보면, 초기 실행 대비 결과 회수가 가장 빠른 축에 속합니다.
              </p>
              <p className="mt-4 text-base leading-8 text-[#CBD5E1]">
                추천 시작안은
                {' '}
                <span className="font-semibold text-[#F8FAFC]">{result.topCategory.name}</span>
                ,
                보조 확장안은
                {' '}
                <span className="font-semibold text-[#F8FAFC]">{result.secondaryCategory.name}</span>
                입니다.
                초반 10개 콘텐츠는 주력 카테고리 하나로 밀고, 반응 데이터 확보 후 보조 카테고리를 섞는 전략이 가장 합리적입니다.
              </p>

              <div className="mt-8 rounded-2xl border border-[#2F3543] bg-[#171B24] p-5">
                <div className="text-sm font-semibold text-[#F8FAFC]">요즘 잘 되는 세부 카테고리 (성향 적합도 기준)</div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {result.trendingNiches.map((niche) => (
                    <span
                      key={niche.id}
                      className="inline-flex items-center gap-2 rounded-full border border-[#374151] bg-[#12151D] px-3 py-1.5 text-xs font-medium text-[#CBD5E1]"
                    >
                      {niche.name}
                      <span className="font-semibold text-[#F8FAFC]">적합도 {niche.fitScore}</span>
                    </span>
                  ))}
                </div>
              </div>

              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={handleRestart}
                  className="inline-flex h-12 items-center justify-center rounded-full border border-[#374151] bg-[#171B24] px-6 text-sm font-semibold text-[#E5E7EB] transition hover:bg-[#1E2432]"
                >
                  다시진단하기
                </button>
                <a
                  href="/studio"
                  className="btn-solid-contrast inline-flex h-12 items-center justify-center rounded-full px-6 text-sm font-semibold transition hover:bg-white"
                >
                  분석시작해보기
                </a>
              </div>
            </div>
          </section>
        )}
      </div>
    </main>
  )
}

function AuthScreen({
  mode,
  title,
  subtitle,
  primaryLabel,
  secondaryHref,
  secondaryLabel,
  onSubmit,
  redirectAfterSubmit = true,
  authRedirectPath,
}) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [agreeToTerms, setAgreeToTerms] = useState(false)
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isOAuthSubmitting, setIsOAuthSubmitting] = useState(false)
  const [rememberMe, setRememberMe] = useState(() => getAuthPersistMode())

  return (
    <main
      className="hk-brand relative flex min-h-screen items-center justify-center overflow-hidden bg-[#0D0F14] px-6 py-10"
      style={{
        ...FABRIC_DARK_BACKGROUND,
      }}
    >
      <FabricBackgroundOverlay />

      <div className="hk-auth-card relative w-full max-w-[440px] overflow-hidden rounded-[34px] border border-[#3a414f] bg-[linear-gradient(180deg,rgba(19,23,32,0.96)_0%,rgba(15,19,28,0.94)_100%)] p-8 shadow-[0_34px_90px_rgba(0,0,0,0.62)] backdrop-blur-xl">
        <div className="pointer-events-none absolute -right-16 -top-20 h-60 w-60 rounded-full bg-[#faf9f6]/7 blur-3xl" />
        <div className="pointer-events-none absolute -left-16 bottom-[-90px] h-56 w-72 rounded-full bg-[#868584]/8 blur-3xl" />
        <a href="/" className="inline-flex items-center text-xs font-medium text-[#A1A8B5] transition hover:text-[#D1D5DB]">
          &lt; Home
        </a>

        <h1 className="mt-6 text-center text-[36px] font-bold tracking-[-0.04em] text-[#F8FAFC]">
          {title}
        </h1>
        <p className="mt-3 text-center text-sm leading-6 text-[#9CA3AF]">{subtitle}</p>

        <div className="mt-8 grid gap-4">
          {mode === 'signup' ? (
            <label className="grid gap-2">
              <span className="text-sm font-medium text-[#CBD5E1]">이름</span>
              <input
                value={displayName}
                onChange={(event) => {
                  setDisplayName(event.target.value)
                  setError('')
                }}
                placeholder="홍길동"
                className="warp-input h-12 rounded-2xl px-4 text-sm outline-none transition"
              />
            </label>
          ) : null}
          <label className="grid gap-2">
            <span className="text-sm font-medium text-[#CBD5E1]">이메일</span>
            <input
              value={email}
              onChange={(event) => {
                setEmail(event.target.value)
                setError('')
              }}
              placeholder="your@email.com"
              className="warp-input h-12 rounded-2xl px-4 text-sm outline-none transition"
            />
          </label>
          <label className="grid gap-2">
            <span className="text-sm font-medium text-[#CBD5E1]">비밀번호</span>
            <input
              type="password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value)
                setError('')
              }}
              placeholder="••••••••"
              className="warp-input h-12 rounded-2xl px-4 text-sm outline-none transition"
            />
          </label>
          {mode === 'signup' ? (
            <label className="grid gap-2">
              <span className="text-sm font-medium text-[#CBD5E1]">비밀번호 확인</span>
              <input
                type="password"
                value={confirmPassword}
                onChange={(event) => {
                  setConfirmPassword(event.target.value)
                  setError('')
                }}
                placeholder="••••••••"
                className="warp-input h-12 rounded-2xl px-4 text-sm outline-none transition"
              />
            </label>
          ) : null}
          {mode === 'login' ? (
            <label className="mt-1 inline-flex items-center gap-2 text-sm text-[#CBD5E1]">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(event) => setRememberMe(event.target.checked)}
                className="h-4 w-4 rounded border border-[#4B5563] bg-[#171B24] accent-[#D1D5DB]"
              />
              자동 로그인
            </label>
          ) : null}
          {mode === 'signup' ? (
            <label className="mt-1 inline-flex items-center gap-2 text-sm text-[#CBD5E1]">
              <input
                type="checkbox"
                checked={agreeToTerms}
                onChange={(event) => setAgreeToTerms(event.target.checked)}
                className="h-4 w-4 rounded border border-[#4B5563] bg-[#171B24] accent-[#D1D5DB]"
              />
              서비스 이용약관 및 개인정보 처리방침에 동의합니다.
            </label>
          ) : null}
        </div>

        {error ? <div className="mt-4 text-sm text-[#dc2626]">{error}</div> : null}

        <button
          type="button"
          disabled={isSubmitting}
          onClick={async () => {
            try {
              setIsSubmitting(true)
              if (mode === 'signup') {
                if (!displayName.trim()) {
                  throw new Error('이름을 입력해주세요.')
                }
                if (password.length < 8) {
                  throw new Error('비밀번호는 8자 이상 입력해주세요.')
                }
                if (password !== confirmPassword) {
                  throw new Error('비밀번호 확인이 일치하지 않습니다.')
                }
                if (!agreeToTerms) {
                  throw new Error('약관 동의 후 회원가입을 진행해주세요.')
                }
              }
              setAuthPersistMode(mode === 'login' ? rememberMe : true)
              const result = await onSubmit({
                loginId: email,
                password,
                accountName: mode === 'signup' ? displayName.trim() : email.split('@')[0] || email,
              })
              if (mode === 'signup' && result?.requiresEmailConfirmation) {
                if (result?.rateLimited) {
                  window.alert('인증 메일은 30초 간격으로만 다시 요청할 수 있습니다. 받은 메일을 확인한 뒤 로그인해주세요.')
                } else {
                  window.alert('회원가입 완료. 이메일 인증 후 로그인해주세요.')
                }
                window.location.assign('/login')
                return
              }
              if (mode === 'signup' && result?.alreadyRegistered) {
                setError('이미 가입된 계정입니다. 회원가입이 아니라 로그인으로 이동해서 진행해주세요.')
                return
              }
              if (redirectAfterSubmit) {
                window.location.assign(consumePostAuthRedirectPath(result?.nextPath || '/purchase'))
              }
            } catch (nextError) {
              setError(nextError.message || `${primaryLabel}에 실패했습니다.`)
            } finally {
              setIsSubmitting(false)
            }
          }}
          className="btn-solid-contrast mt-8 flex h-12 w-full items-center justify-center rounded-2xl text-sm font-semibold transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-70"
        >
          {primaryLabel}
        </button>

        <div className="mt-4 flex items-center gap-3 text-xs text-[#9CA3AF]">
          <span className="h-px flex-1 bg-white/10" />
          or
          <span className="h-px flex-1 bg-white/10" />
        </div>

        <button
          type="button"
          disabled={isOAuthSubmitting}
          onClick={async () => {
            try {
              setIsOAuthSubmitting(true)
              setError('')
              setAuthPersistMode(mode === 'login' ? rememberMe : true)
              const redirectTo = getAuthRedirectUrl(authRedirectPath)
              const { error: oauthError } = await supabase.auth.signInWithOAuth({
                provider: 'google',
                options: {
                  redirectTo,
                },
              })

              if (oauthError) {
                throw oauthError
              }
            } catch (nextError) {
              setError(nextError.message || 'Google 로그인에 실패했습니다.')
              setIsOAuthSubmitting(false)
            }
          }}
          className="warp-outline-button mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-70"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4">
            <path fill="#EA4335" d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.8-5.4 3.8-3.2 0-5.9-2.7-5.9-6s2.7-6 5.9-6c1.8 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.4 14.6 2.4 12 2.4 6.8 2.4 2.6 6.7 2.6 12s4.2 9.6 9.4 9.6c5.4 0 9-3.8 9-9.1 0-.6-.1-1-.1-1.4H12Z" />
          </svg>
          Google로 계속하기
        </button>

        <div className="mt-6 text-center text-sm text-[#9CA3AF]">
          {mode === 'login' ? '계정이 없나요? ' : '이미 계정이 있나요? '}
          <a href={secondaryHref} className="font-semibold text-[#F3F4F6]">
            {secondaryLabel}
          </a>
        </div>
      </div>
    </main>
  )
}

const RF_CATEGORY_KEYS = [
  'beauty',
  'fashion',
  'self_growth',
  'finance',
  'ai_tech',
  'home_living',
  'cooking',
  'fitness',
  'relationship',
  'daily_life',
  'pet',
  'travel',
  'professional_brand',
]

const RF_STYLE_KEYS = ['informative', 'empathetic', 'problem_solving', 'review', 'storytelling']
const RF_MONETIZATION_KEYS = ['group_buy', 'affiliate', 'ad_collab', 'digital_product', 'consulting', 'service_sale']
const RF_PRODUCTION_KEYS = ['face_on', 'face_partial', 'face_off', 'hand_product', 'screen_recording', 'text_slide', 'voice_over']

const RF_CATEGORY_META = {
  beauty: { label: '뷰티', marketSummary: '글로벌 6,500억 달러 규모, 국내 8조 원대 이상 소비 시장', growthSummary: '산업 인접 기준 연 5%대 성장 추정', conversionRate: 4.8, competition: 62, monetizationSpeed: 82 },
  fashion: { label: '패션', marketSummary: '온라인 패션 거래액 상위권 유지', growthSummary: '마이크로 브랜드 숏폼 유입 확산', conversionRate: 4.2, competition: 66, monetizationSpeed: 76 },
  self_growth: { label: '자기계발', marketSummary: '교육/자기계발 디지털 상품 수요 확대', growthSummary: '문제 해결형 포맷의 LTV가 높음', conversionRate: 3.9, competition: 58, monetizationSpeed: 74 },
  finance: { label: '재테크', marketSummary: '개인 자산관리 관심층 확대로 정보형 수요 증가', growthSummary: '입문자 정리형 포맷의 재방문율 상승', conversionRate: 3.7, competition: 61, monetizationSpeed: 72 },
  ai_tech: { label: 'AI/테크', marketSummary: '자동화/툴 활용 시장이 빠르게 확대', growthSummary: '화면녹화 기반 실전 포맷 효율 상승', conversionRate: 4.1, competition: 55, monetizationSpeed: 79 },
  home_living: { label: '홈/리빙', marketSummary: '살림/정리 카테고리 반복 구매 빈도 높음', growthSummary: '문제 해결형 숏폼의 저장률 우수', conversionRate: 4.5, competition: 57, monetizationSpeed: 80 },
  cooking: { label: '요리', marketSummary: '레시피/주방템 시장은 계절성 수요 강함', growthSummary: '짧은 레시피 비교 포맷 클릭률 우수', conversionRate: 4.4, competition: 59, monetizationSpeed: 78 },
  fitness: { label: '피트니스', marketSummary: '홈트/건강 루틴 시장 수요 지속', growthSummary: '루틴 제시형 콘텐츠 재시청률 높음', conversionRate: 3.8, competition: 64, monetizationSpeed: 71 },
  relationship: { label: '관계/연애', marketSummary: '공감형 카테고리 댓글 밀도 높음', growthSummary: '경험담+해결가이드 결합 포맷 확산', conversionRate: 3.4, competition: 63, monetizationSpeed: 67 },
  daily_life: { label: '일상/브이로그', marketSummary: '광고/브랜디드 협업 친화 카테고리', growthSummary: '캐릭터형 계정 팬덤 축적 시 확장성 높음', conversionRate: 3.3, competition: 69, monetizationSpeed: 65 },
  pet: { label: '반려동물', marketSummary: '반려동물 시장 성장과 제품 추천 전환 강세', growthSummary: '문제 해결형 루틴 콘텐츠 저장률 우수', conversionRate: 4.3, competition: 56, monetizationSpeed: 79 },
  travel: { label: '여행', marketSummary: '경험형 콘텐츠 도달은 강하지만 계절성 존재', growthSummary: '동선 가이드 결합 시 전환 효율 개선', conversionRate: 3.2, competition: 68, monetizationSpeed: 63 },
  professional_brand: { label: '전문직 브랜딩', marketSummary: '전문 서비스/상담형 리드 확보 유리', growthSummary: '신뢰형 전달 시 고단가 전환 가능성 큼', conversionRate: 3.8, competition: 51, monetizationSpeed: 77 },
}

const RF_MONETIZATION_META = {
  group_buy: { label: '공동구매', reason: '반복 구매 제품과 문제 해결형 콘텐츠의 전환 궁합이 높습니다.' },
  affiliate: { label: '어필리에이트', reason: '리뷰형/비교형 콘텐츠에서 클릭-구매 흐름을 빠르게 만들 수 있습니다.' },
  ad_collab: { label: '브랜드 협업/광고', reason: '도달형/스토리형 포맷에서 협업 제안으로 연결하기 좋습니다.' },
  digital_product: { label: '디지털 상품', reason: '정보형 전문성 자산을 전자책/템플릿/강의로 패키징하기 좋습니다.' },
  consulting: { label: '컨설팅', reason: '문제 해결형 포지션이 명확할수록 상담 전환이 유리합니다.' },
  service_sale: { label: '서비스 판매', reason: '코칭/맞춤 서비스형 비즈니스와 연결이 쉽습니다.' },
}

const RF_INSTAGRAM_WHY_NOW = [
  '인스타그램은 단순 SNS를 넘어 검색·추천·구매까지 이어지는 생활형 플랫폼으로 자리잡았고, 국내 MAU도 2025년 대비 약 100만 명 이상 증가한 흐름으로 추정됩니다.',
  '릴스 중심 숏폼 구조 덕분에 팔로워 규모가 작아도 추천 피드 유입이 가능해 초기 계정도 실험-학습 사이클을 빠르게 돌릴 수 있습니다.',
  '글로벌 디지털 광고 집행비에서 숏폼 비중은 지속 확대 중이며, 국내 디지털 광고 시장도 약 26조 원 수준까지 커지며 브랜드 예산이 크리에이터로 이동하고 있습니다.',
  '숏폼의 장점은 제작 단가 대비 테스트 속도입니다. 같은 주제도 오프닝/구성/CTA만 바꿔 1주 단위로 여러 버전을 검증할 수 있어 학습 효율이 높습니다.',
  '지금의 인스타그램은 조회수 중심에서 저장·공유·DM·링크 클릭 같은 행동 지표 중심으로 전환되고 있어 소규모 계정도 매출 기여를 만들 여지가 커졌습니다.',
  '결론적으로 지금은 “계정 규모”보다 “명확한 문제 해결 포맷”이 성과를 좌우하는 구간이라, 초보 시작자에게도 진입 타이밍이 유리한 시장입니다.',
]

const RF_CATEGORY_ACTION_BLUEPRINT = {
  beauty: { directions: ['트러블 피부 문제 해결형', '루틴 전후 비교형'], monetization: ['group_buy', 'affiliate'] },
  fashion: { directions: ['체형/상황별 코디 해결형', '가격대별 비교 추천형'], monetization: ['affiliate', 'group_buy'] },
  self_growth: { directions: ['실행 루틴 코칭형', '목표 달성 체크리스트형'], monetization: ['digital_product', 'consulting'] },
  finance: { directions: ['지출/자산관리 구조화형', '초보 투자 원칙 정리형'], monetization: ['digital_product', 'consulting'] },
  ai_tech: { directions: ['직장인 업무 자동화형', 'AI 툴 실전 비교형'], monetization: ['digital_product', 'affiliate'] },
  home_living: { directions: ['생활 문제 즉시 해결형', '정리/청소 루틴 최적화형'], monetization: ['group_buy', 'affiliate'] },
  cooking: { directions: ['10분 실전 레시피형', '상황별 식단 해결형'], monetization: ['group_buy', 'affiliate'] },
  fitness: { directions: ['초보 루틴 점진 개선형', '목표형 식단/운동 가이드형'], monetization: ['digital_product', 'affiliate'] },
  relationship: { directions: ['공감 기반 문제 해결형', '상황별 대화 가이드형'], monetization: ['consulting', 'digital_product'] },
  daily_life: { directions: ['현실 공감 스토리형', '일상 효율 개선형'], monetization: ['ad_collab', 'affiliate'] },
  pet: { directions: ['반려 문제 해결 루틴형', '보호자 실사용 리뷰형'], monetization: ['group_buy', 'affiliate'] },
  travel: { directions: ['예산 최적화 동선형', '상황별 여행 체크리스트형'], monetization: ['affiliate', 'ad_collab'] },
  professional_brand: { directions: ['전문직 신뢰 확보형', '사례 기반 리드 전환형'], monetization: ['consulting', 'service_sale'] },
}

const RF_CATEGORY_MARKET_NARRATIVE = {
  beauty: `뷰티 카테고리는 인스타그램 수익화 관점에서 가장 검증된 분야 중 하나입니다. 글로벌 약 6,500억 달러, 국내 약 8조 원 이상의 시장 규모를 형성하고 있으며, 스킨케어·색조를 중심으로 꾸준한 성장세가 이어지고 있습니다.

인스타그램에서는 제품 자체보다 사용감, 전후 변화, 루틴 제안이 콘텐츠로 전환되기 쉬워 초기 계정도 빠르게 반응을 얻기 유리합니다. 특히 피부 고민 해결, 성분 비교, 실제 후기 신뢰도가 전환에 직결되어 작은 계정도 설득력 있는 콘텐츠만 있으면 구매 연결 가능성이 높습니다.

또한 선크림·클렌징·앰플 같은 반복 구매 제품군이 많아 공동구매와 제휴 마케팅 전환 구조가 빠르게 형성됩니다.`,
  fashion: `패션 카테고리는 인스타그램과 가장 자연스럽게 맞닿아 있는 분야로, 대중성·확장성·수익화 가능성을 동시에 갖춘 시장입니다. 글로벌 약 1조 5천억 달러, 국내 약 50조 원 규모이며 트렌드 순환 덕분에 꾸준한 수요가 유지됩니다.

인스타그램에서는 체형 보정, 출근룩, 가격대별 코디처럼 실용 기준이 분명할수록 저장과 공유가 활발하게 발생합니다. 팔로워 규모가 크지 않아도 구매 의사결정에 직접 도움이 되는 포맷이면 전환으로 연결되기 쉽습니다.

경쟁이 높은 만큼 단순 코디보다 체형·예산·직업군·상황 같은 니치 기준을 선명하게 잡을수록 빠른 차별화가 가능합니다.`,
  self_growth: `자기계발 카테고리는 단순 조회를 넘어 지식·프레임 자체를 판매할 수 있는 고부가가치 시장입니다. 글로벌 약 4,200억 달러, 국내 약 6조 원 규모이며 연평균 약 9.1% 성장으로 확장성이 큽니다.

인스타그램에서는 긴 강의보다 짧고 바로 적용 가능한 인사이트 콘텐츠가 강하게 작동합니다. 이 분야는 저장·재시청·링크 클릭 같은 행동 지표가 높아 실제 수익화로 이어지기 좋은 특징이 있습니다.

전자책·템플릿·강의·코칭으로 확장하기 쉬워 팔로워 수가 크지 않아도 문제 해결 능력과 구조화된 콘텐츠만 갖추면 높은 객단가 매출을 만들 수 있습니다.

특히 자기계발 카테고리는 콘텐츠 수명이 상대적으로 긴 편입니다. 유행성 이슈보다 원리·루틴·체계 중심 콘텐츠가 많아 게시물 1개가 장기간 검색·저장 트래픽을 가져오는 경우가 많습니다. 이 특성은 광고형 수익뿐 아니라 디지털 상품 전환에도 유리하게 작동합니다.

또한 “문제 정의 → 실행 방법 → 점검 체크리스트” 구조가 명확할수록 신뢰도가 빠르게 올라가며, 계정 규모보다 문제 해결의 선명도가 전환율을 좌우합니다. 즉 초기 단계에서도 포맷만 제대로 잡으면 성장과 수익화를 동시에 만들 수 있는 카테고리입니다.`,
  finance: `재테크 카테고리는 높은 관심도와 실질적 수익 연결 가능성을 동시에 갖춘 분야입니다. 글로벌 약 4,500억 달러, 국내 약 15조 원 규모이며 연평균 약 12.5% 성장률을 보입니다.

인스타그램에서는 복잡한 이론보다 지출 구조, 관리 순서, 체크리스트처럼 즉시 실행 가능한 정보형 콘텐츠가 높은 반응을 얻습니다. 저장과 재방문이 높아 신뢰 형성에 유리하고, 신뢰는 곧 전환으로 이어집니다.

자산관리 앱·금융 플랫폼 제휴, 예산 템플릿·입문 가이드 판매, 상담형 전환까지 확장 가능한 구조라 중장기 수익화에도 강점이 있습니다.`,
  ai_tech: `AI/테크 카테고리는 2026년 기준 가장 빠르게 성장하는 지식형 시장 중 하나입니다. 글로벌 약 1,200억 달러, 국내 약 2조 원 규모이며 연평균 약 31% 성장으로 상승 탄력이 매우 큽니다.

인스타그램에서는 이론보다 실전 활용 사례가 더 잘 작동합니다. 직장인 자동화, 콘텐츠 제작, 업무 효율화처럼 구체적인 사용 장면을 보여주면 반응과 저장을 동시에 확보하기 쉽습니다.

화면 녹화 중심으로 운영할 수 있어 얼굴 비노출 계정도 진입이 쉽고, 프롬프트 템플릿·자동화 상품·강의·컨설팅으로 고부가가치 확장이 가능합니다.`,
  home_living: `홈/리빙 카테고리는 화려함보다 실전 전환이 강한 시장입니다. 글로벌 약 2,800억 달러, 국내 약 12조 원 규모이며 연평균 약 5.2%의 안정적인 성장세를 보입니다.

정리 전후·청소 전후처럼 눈에 보이는 변화가 즉각적 만족을 만들어 저장·공유가 활발합니다. 얼굴 노출 없이 손·공간·도구 중심으로도 충분히 제작 가능해 운영 부담이 낮습니다.

수납용품·청소도구·주방용품 등 반복 구매 제품이 많고 시즌 수요도 뚜렷해 공동구매·제휴 전환이 안정적으로 형성됩니다.`,
  cooking: `요리 카테고리는 일상성과 소비가 직접 연결되는 분야입니다. 글로벌 약 4,000억 달러, 국내 약 10조 원 규모이며 연평균 약 7.4% 성장으로 안정적인 수요가 유지됩니다.

완성 비주얼과 짧은 조리 과정을 결합한 숏폼은 도달과 저장을 동시에 만들기 좋습니다. 특히 재료가 적고 따라 하기 쉬운 레시피일수록 재시청과 공유가 높아집니다.

식재료·밀키트·주방도구 등 연계 제품군이 넓어 공동구매·제휴 전환에 유리하고, 레시피북·식단표 같은 디지털 확장도 가능합니다.`,
  fitness: `피트니스 카테고리는 루틴 기반 재방문이 강한 분야입니다. 운동·식단은 단발성보다 반복 소비 성격이 강해, 계정 충성도와 장기 전환을 만들기 좋습니다.

인스타그램에서는 전후 비교, 초보 루틴, 자세 교정, 식단 실전 팁처럼 즉시 적용 가능한 콘텐츠가 저장률을 끌어올립니다. 특히 짧은 체크리스트형 포맷은 입문자 유입에 강합니다.

보충제·홈트 도구·디지털 루틴 플랜·코칭 상품까지 수익 경로를 다층적으로 설계할 수 있어 LTV 관점에서도 경쟁력이 있습니다.`,
  relationship: `관계/연애 카테고리는 공감 밀도가 높은 커뮤니티형 시장입니다. 댓글·DM 기반 상호작용이 활발해 신뢰를 빠르게 쌓기 좋고, 상담형 전환으로 이어지기 유리합니다.

인스타그램에서는 상황별 대화법, 갈등 해결 프레임, 감정 정리 루틴처럼 현실 문제를 바로 다루는 포맷이 높은 체류와 저장을 만듭니다. 스토리텔링과 문제 해결형을 함께 쓰면 반응 폭이 커집니다.

디지털 가이드·체크리스트·코칭형 상품으로 확장 가능해 조회수 중심이 아니라 신뢰 중심 수익화를 노리기 좋은 분야입니다.`,
  daily_life: `일상/브이로그 카테고리는 도달 확장과 팬덤 축적에 강한 분야입니다. 캐릭터성과 루틴이 쌓일수록 협업·광고 연결 가능성이 커지는 구조입니다.

인스타그램에서 일상 콘텐츠는 정보와 공감을 섞을수록 반응이 좋아집니다. 단순 기록보다 효율 팁, 경험 기반 인사이트를 함께 제시하면 저장·재방문이 빠르게 올라갑니다.

브랜드 협업, 제휴, 자체 상품 연결까지 단계적으로 확장하기 쉬워 초기엔 성장, 중기엔 수익화로 전환하는 운영 전략에 적합합니다.`,
  pet: `반려동물 카테고리는 감성 도달력과 커머스 전환이 동시에 강한 분야입니다. 글로벌 약 3,000억 달러, 국내 약 4~6조 원 규모이며 연평균 약 6.7% 성장 중입니다.

보호자들은 실사용 후기와 경험 기반 정보를 중요하게 보기 때문에 팔로워 규모가 작아도 공감과 신뢰 중심 콘텐츠는 높은 반응과 전환으로 이어질 수 있습니다.

사료·간식·위생용품 같은 반복 구매 제품군이 중심이라 공동구매·제휴 구조가 강하고, 관리 가이드·체크리스트 같은 지식형 확장도 가능합니다.`,
  travel: `여행 카테고리는 감성 도달과 제휴 수익화를 동시에 노릴 수 있는 시장입니다. 글로벌 약 9,500억 달러, 국내 약 25조 원 규모이며 연평균 약 10.2% 성장세를 보입니다.

풍경 위주의 콘텐츠보다 일정·예산·동선 정보를 결합한 실용형 포맷이 저장과 클릭 전환을 더 잘 만듭니다. 특히 초보 여행자용 체크리스트형 콘텐츠가 반응이 높습니다.

항공·숙소·액티비티·보험 등 제휴 포인트가 다양해 어필리에이트 확장성이 크고, 일정표·가이드맵 같은 디지털 상품 연결도 용이합니다.`,
  professional_brand: `전문직 브랜딩 카테고리는 조회수보다 신뢰와 매출 전환에 강한 고단가 시장입니다. 글로벌 약 1,500억 달러, 국내 약 7조 원 규모이며 연평균 약 11.8% 성장 흐름을 보입니다.

인스타그램에서는 사례 기반 문제 해결, 자주 묻는 질문, 숫자 중심 성과 설명 포맷이 상담 문의로 이어지기 쉽습니다. 적은 팔로워여도 타깃 정확도가 높으면 성과가 나오는 구조입니다.

컨설팅·교육·대행·리드 수수료 등 고부가가치 수익모델로 확장 가능해 장기 브랜딩과 매출 전환을 동시에 만들기 좋습니다.`,
}

function rfStyleLabel(styleKey) {
  return {
    informative: '정보형',
    empathetic: '공감형',
    problem_solving: '문제 해결형',
    review: '리뷰형',
    storytelling: '스토리형',
  }[styleKey] || '정보형'
}

function rfProductionLabel(productionKey) {
  return {
    face_on: '얼굴 노출 진행',
    face_partial: '부분 노출 진행',
    face_off: '비노출 진행',
    hand_product: '손/제품 시연',
    screen_recording: '화면 녹화',
    text_slide: '텍스트 슬라이드',
    voice_over: '보이스오버',
  }[productionKey] || '부분 노출 진행'
}

function rfBuildComprehensiveSummary(result, selectedCategory) {
  if (!result || !selectedCategory) return ''
  const style = rfStyleLabel(result.dominantStyleKey)
  const production = rfProductionLabel(result.dominantProductionKey)
  const topCategories = result.topCategories || []
  const selectedRank = Math.max(1, topCategories.findIndex((item) => item.key === selectedCategory.key) + 1)
  const orderText = topCategories.map((item) => item.label).join(' → ')

  return [
    `응답 패턴을 종합하면 현재 성향은 ${style} 전달을 중심으로 ${production} 방식에서 강점이 뚜렷합니다.`,
    `현재 선택한 카테고리는 ${selectedCategory.label}이며 추천 순위는 ${selectedRank}순위입니다.`,
    orderText ? `전체 우선순위는 ${orderText} 순으로 집계됐습니다.` : '',
    `즉 지금은 선택한 카테고리의 실행 포맷으로 빠르게 테스트해 초기 반응과 전환 데이터를 확보하는 전략이 가장 유리합니다.`,
  ].join(' ')
}

function rfGrowthLevel(value) {
  if (value >= 37) return '좋음'
  if (value >= 32) return '보통'
  return '다소 어려움'
}

function rfConversionLevel(value) {
  if (value >= 4.2) return '좋음'
  if (value >= 3.6) return '보통'
  return '다소 어려움'
}

function rfCompetitionLevel(value) {
  if (value >= 63) return '상'
  if (value >= 56) return '중'
  return '하'
}

function rfMonetizationLevel(value) {
  if (value >= 78) return '높음'
  if (value >= 70) return '보통'
  return '다소 어려움'
}

const RF_LIKERT_OPTIONS = [
  { value: 2, label: '매우 그렇다' },
  { value: 1, label: '그렇다' },
  { value: 0, label: '보통이다' },
  { value: -1, label: '아니다' },
  { value: -2, label: '매우 아니다' },
]

const RF_CATEGORY_SEED_OPTIONS = [
  { code: 'beauty', label: '뷰티', description: '스킨케어/메이크업/제품 비교' },
  { code: 'fashion', label: '패션', description: '코디/체형/스타일링' },
  { code: 'self_growth', label: '자기계발', description: '루틴/생산성/습관 개선' },
  { code: 'finance', label: '재테크', description: '지출관리/투자 기초/자산관리' },
  { code: 'ai_tech', label: 'AI/테크', description: 'AI 활용/자동화/툴 실전' },
  { code: 'home_living', label: '홈/리빙', description: '정리/청소/생활 효율' },
  { code: 'cooking', label: '요리', description: '레시피/식단/주방 루틴' },
  { code: 'fitness', label: '피트니스', description: '운동 루틴/자세/건강 관리' },
  { code: 'relationship', label: '관계/연애', description: '대화법/갈등 해결/공감' },
  { code: 'daily_life', label: '일상/브이로그', description: '일상 기록/루틴/라이프스타일' },
  { code: 'pet', label: '반려동물', description: '반려 케어/용품/행동 팁' },
  { code: 'travel', label: '여행', description: '일정/예산/동선 가이드' },
  { code: 'professional_brand', label: '전문직 브랜딩', description: '신뢰형 정보/리드 전환' },
]

const RF_QUESTIONS = [
  {
    code: 'Q1_CATEGORY_SEED',
    type: 'multi_select',
    title: '먼저, 관심 있는 카테고리를 최대 3개 골라주세요.',
    subtitle: '최종 확정이 아니라 초기 시드 가중치로만 반영됩니다.',
    options: RF_CATEGORY_SEED_OPTIONS.map((option) => ({
      ...option,
      effects: { categoryScores: { [option.code]: 5 } },
    })),
    maxSelect: 3,
  },
  { code: 'Q1_INFO_ORGANIZE', type: 'likert', title: '나는 정보를 쉽게 정리해서 전달하는 편이다.', subtitle: '정보형 전달력과 문제해결형 기초 성향을 봅니다.', effects: { styleScores: { informative: 2, problem_solving: 1 }, categoryScores: { self_growth: 1, ai_tech: 1, finance: 1, professional_brand: 1 } } },
  { code: 'Q2_EMPATHY', type: 'likert', title: '나는 감정이나 공감 포인트를 말로 풀어내는 편이다.', subtitle: '공감형/스토리형 콘텐츠 적합도를 측정합니다.', effects: { styleScores: { empathetic: 2, storytelling: 1 }, categoryScores: { relationship: 2, daily_life: 1, travel: 1 } } },
  { code: 'Q3_PROBLEM_SOLVING', type: 'likert', title: '나는 다른 사람의 문제를 듣고 해결책을 제시하는 게 익숙하다.', subtitle: '문제 해결형 콘텐츠와 컨설팅형 수익 적합도를 봅니다.', effects: { styleScores: { problem_solving: 2 }, monetizationScores: { consulting: 1 }, categoryScores: { self_growth: 1, finance: 1, professional_brand: 1, fitness: 1, home_living: 1 } } },
  { code: 'Q4_REVIEW_PREFERENCE', type: 'likert', title: '제품이나 도구를 직접 써보고 비교해보는 걸 좋아한다.', subtitle: '리뷰형 콘텐츠와 제품 전환 구조 적합도를 봅니다.', effects: { styleScores: { review: 2 }, monetizationScores: { affiliate: 1, group_buy: 1 }, categoryScores: { beauty: 1, fashion: 1, ai_tech: 1, home_living: 1, pet: 1, fitness: 1, cooking: 1 } } },
  { code: 'Q5_FACE_COMFORT', type: 'likert', title: '카메라 앞에서 내 얼굴이나 목소리를 드러내는 게 편하다.', subtitle: '노출 성향과 제작 방식 추천에 반영됩니다.', effects: { productionScores: { face_on: 2, voice_over: 1 } }, special: 'face_comfort' },
  {
    code: 'Q7_IMPRESSION',
    type: 'single_choice',
    title: '사람들이 내 콘텐츠를 보고 가장 먼저 느꼈으면 하는 건?',
    subtitle: '콘텐츠 첫인상 목표를 정합니다.',
    options: [
      { code: 'USEFUL', label: '유용하다', description: '정리되어 있고 바로 써먹을 수 있다', effects: { styleScores: { informative: 4, problem_solving: 3 }, categoryScores: { self_growth: 2, ai_tech: 2, finance: 2, home_living: 1, fitness: 1 } } },
      { code: 'TRUST', label: '믿음 간다', description: '검증된 기준과 경험이 느껴진다', effects: { styleScores: { problem_solving: 3, review: 2 }, categoryScores: { beauty: 2, professional_brand: 2, finance: 1, pet: 1, cooking: 1 } } },
      { code: 'FUN', label: '재밌다 / 표현력이 좋다', description: '몰입감 있고 계속 보게 된다', effects: { styleScores: { storytelling: 3, empathetic: 2 }, categoryScores: { daily_life: 2, relationship: 2, fashion: 1, travel: 1 } } },
    ],
  },
  {
    code: 'Q8_FAST_MONETIZATION',
    type: 'single_choice',
    title: '가장 빨리 수익으로 연결하고 싶은 방식은?',
    subtitle: '초기 수익화 루트 가중치를 강하게 반영합니다.',
    options: [
      { code: 'PRODUCT', label: '제품 추천/판매', description: '리뷰/추천 기반 전환', effects: { monetizationScores: { group_buy: 5, affiliate: 4 }, categoryScores: { beauty: 2, fashion: 2, home_living: 2, cooking: 2, pet: 2, fitness: 1 } } },
      { code: 'KNOWLEDGE', label: '지식/노하우 판매', description: '전자책/강의/컨설팅', effects: { monetizationScores: { digital_product: 5, consulting: 3 }, categoryScores: { self_growth: 2, ai_tech: 2, finance: 2, professional_brand: 2 } } },
      { code: 'BRAND_COLLAB', label: '광고/브랜드 협업', description: '도달 기반 협업', effects: { monetizationScores: { ad_collab: 5 }, categoryScores: { daily_life: 2, beauty: 1, fashion: 2, travel: 2, relationship: 1 } } },
    ],
  },
  {
    code: 'Q9_PRODUCTION_STRENGTH',
    type: 'single_choice',
    title: '가장 자신 있는 제작 방식은?',
    subtitle: '실행 난이도와 꾸준함을 동시에 반영합니다.',
    options: [
      { code: 'HAND_PRODUCT', label: '손/제품 시연', description: '제품 보여주며 설명하기', effects: { productionScores: { hand_product: 4 }, styleScores: { review: 2 }, categoryScores: { beauty: 2, cooking: 2, home_living: 2, pet: 1, fitness: 1 } } },
      { code: 'SCREEN_RECORDING', label: '화면 녹화/자료 정리', description: '툴 사용법, 정보형 정리', effects: { productionScores: { screen_recording: 4, text_slide: 1 }, styleScores: { informative: 2 }, categoryScores: { ai_tech: 3, finance: 2, professional_brand: 2 } } },
      { code: 'TALK_STORY', label: '말하기/경험 공유', description: '스토리텔링 중심 진행', effects: { productionScores: { face_on: 2, voice_over: 2 }, styleScores: { storytelling: 2, empathetic: 2 }, categoryScores: { daily_life: 2, self_growth: 1, relationship: 1, travel: 1 } } },
    ],
  },
  {
    code: 'Q10_QUARTER_GOAL',
    type: 'single_choice',
    title: '초기 3개월 목표에 가장 가까운 건?',
    subtitle: '성장 우선순위를 최종 고정합니다.',
    options: [
      { code: 'FIRST_REVENUE', label: '빠르게 첫 매출 만들기', description: '전환 중심 실험 우선', effects: { monetizationScores: { group_buy: 3, affiliate: 3 }, styleScores: { review: 2 }, categoryScores: { beauty: 1, home_living: 1, pet: 1, cooking: 1, fitness: 1 } } },
      { code: 'POSITIONING', label: '전문성 포지션 만들기', description: '신뢰 기반 브랜딩 축적', effects: { monetizationScores: { digital_product: 3, consulting: 2 }, styleScores: { informative: 2 }, categoryScores: { self_growth: 2, ai_tech: 2, finance: 2, professional_brand: 2 } } },
      { code: 'REACH_SCALE', label: '팔로워/도달 빠르게 키우기', description: '조회수/반응 지표 우선', effects: { monetizationScores: { ad_collab: 2 }, styleScores: { storytelling: 2, empathetic: 2 }, categoryScores: { daily_life: 2, fashion: 1, travel: 1 } } },
    ],
  },
  { code: 'Q15_FREQUENT_QUESTION', type: 'free_text', title: '사람들이 나한테 자주 묻는 질문은?', subtitle: '키워드 기반으로 카테고리/콘텐츠 타입을 미세 보정합니다.', placeholder: '예: 피부 뭐 써요? / 돈 관리는 어떻게 해요? / AI 자동화 어떻게 시작해요?' },
  { code: 'Q16_PAY_50K', type: 'free_text', title: '지금 당장 5만원 받고 해결해줄 수 있는 것은?', subtitle: '수익 모델과 카테고리를 상위 후보 내에서 보정합니다.', placeholder: '예: 트러블 피부 루틴 정리 / AI 업무 자동화 템플릿 / 살림 동선 체크리스트' },
]

function rfEmptyMap(keys) {
  return keys.reduce((acc, key) => {
    acc[key] = 0
    return acc
  }, {})
}

function rfCreateScores() {
  return {
    categoryScores: rfEmptyMap(RF_CATEGORY_KEYS),
    styleScores: rfEmptyMap(RF_STYLE_KEYS),
    monetizationScores: rfEmptyMap(RF_MONETIZATION_KEYS),
    productionScores: rfEmptyMap(RF_PRODUCTION_KEYS),
  }
}

function rfCloneScores(scores) {
  return {
    categoryScores: { ...scores.categoryScores },
    styleScores: { ...scores.styleScores },
    monetizationScores: { ...scores.monetizationScores },
    productionScores: { ...scores.productionScores },
  }
}

function rfApplyPatch(scores, patch, factor = 1) {
  if (!patch) return
  ;['categoryScores', 'styleScores', 'monetizationScores', 'productionScores'].forEach((group) => {
    const groupPatch = patch[group]
    if (!groupPatch) return
    Object.entries(groupPatch).forEach(([key, value]) => {
      scores[group][key] = (scores[group][key] || 0) + value * factor
    })
  })
}

function rfObjectiveScore(answerMap) {
  const raw = rfCreateScores()
  RF_QUESTIONS.forEach((question) => {
    const answer = answerMap[question.code]
    if (!answer) return
    if (question.type === 'likert') {
      const value = Number(answer.value || 0)
      rfApplyPatch(raw, question.effects, value)
      if (question.special === 'face_comfort' && value <= -1) {
        raw.productionScores.face_off += Math.abs(value) * 2
        ;['ai_tech', 'finance', 'home_living', 'cooking', 'professional_brand'].forEach((key) => {
          raw.categoryScores[key] += 1
        })
      }
    }
    if (question.type === 'single_choice') {
      const option = question.options.find((it) => it.code === answer.optionCode)
      if (option) rfApplyPatch(raw, option.effects, 1)
    }
    if (question.type === 'multi_select') {
      const selectedOptionCodes = Array.isArray(answer.optionCodes) ? answer.optionCodes : []
      selectedOptionCodes.forEach((optionCode) => {
        const option = question.options.find((it) => it.code === optionCode)
        if (option) rfApplyPatch(raw, option.effects, 1)
      })
    }
  })
  return raw
}

function rfFreeTextAdjust(rawScores, answerMap) {
  const adjusted = rfCloneScores(rawScores)
  const notes = []
  const baseTopCategoryKeys = new Set(rfTopEntries(rawScores.categoryScores, 3).map(([key]) => key))
  const boostCategoryInTop3 = (key, amount, note) => {
    if (!baseTopCategoryKeys.has(key)) return
    adjusted.categoryScores[key] += amount
    if (note) notes.push(note)
  }

  const text = `${answerMap.Q15_FREQUENT_QUESTION?.text || ''}\n${answerMap.Q16_PAY_50K?.text || ''}`.toLowerCase()
  const hasAny = (keywords) => keywords.some((word) => text.includes(word))

  if (hasAny(['피부', '트러블', '화장품', '메이크업', '올리브영'])) {
    boostCategoryInTop3('beauty', 3, '뷰티 키워드 보정')
    adjusted.styleScores.review += 1
    adjusted.monetizationScores.group_buy += 1
    adjusted.monetizationScores.affiliate += 1
  }
  if (hasAny(['정리', '수납', '청소', '주방', '살림'])) {
    boostCategoryInTop3('home_living', 3, '리빙 키워드 보정')
    adjusted.styleScores.problem_solving += 1
    adjusted.monetizationScores.group_buy += 1
  }
  if (hasAny(['ai', '자동화', '업무', '챗gpt', '프롬프트', 'gpt'])) {
    boostCategoryInTop3('ai_tech', 3, 'AI/자동화 키워드 보정')
    adjusted.styleScores.informative += 1
    adjusted.monetizationScores.digital_product += 2
    adjusted.monetizationScores.affiliate += 1
  }
  if (hasAny(['재무', 'etf', '월급', '지출', '가계부', '투자'])) {
    boostCategoryInTop3('finance', 3, '재무 키워드 보정')
    adjusted.styleScores.informative += 1
    adjusted.monetizationScores.digital_product += 1
    adjusted.monetizationScores.consulting += 1
  }
  if (hasAny(['운동', '헬스', '다이어트', '근력', '홈트', '체지방', '식단'])) {
    boostCategoryInTop3('fitness', 3, '피트니스 키워드 보정')
    adjusted.styleScores.problem_solving += 1
    adjusted.monetizationScores.digital_product += 1
  }
  if (hasAny(['여행', '항공', '숙소', '호텔', '동선', '투어', '예산'])) {
    boostCategoryInTop3('travel', 3, '여행 키워드 보정')
    adjusted.styleScores.storytelling += 1
    adjusted.monetizationScores.affiliate += 1
    adjusted.monetizationScores.ad_collab += 1
  }
  if (hasAny(['반려', '강아지', '고양이', '집사', '사료', '산책', '훈련'])) {
    boostCategoryInTop3('pet', 3, '반려동물 키워드 보정')
    adjusted.styleScores.review += 1
    adjusted.monetizationScores.group_buy += 1
    adjusted.monetizationScores.affiliate += 1
  }
  if (hasAny(['연애', '썸', '이별', '커플', '대화', '갈등', '관계'])) {
    boostCategoryInTop3('relationship', 3, '관계/연애 키워드 보정')
    adjusted.styleScores.empathetic += 1
    adjusted.monetizationScores.consulting += 1
  }
  if (hasAny(['컨설팅', '코칭', '상담', '진단', '멘토링'])) {
    adjusted.monetizationScores.consulting += 2
    boostCategoryInTop3('professional_brand', 2, '상담/코칭 키워드 보정')
  }

  return { adjusted, notes }
}

function rfTopEntries(scoreMap, count) {
  return Object.entries(scoreMap).sort((a, b) => b[1] - a[1]).slice(0, count)
}

function rfBuildActionPlanForCategory(categoryKey, categoryLabel, styleKey, productionKey, monetizationScores) {
  const styleLabel = rfStyleLabel(styleKey)
  const prodLabel = rfProductionLabel(productionKey)
  const blueprint = RF_CATEGORY_ACTION_BLUEPRINT[categoryKey] || {
    directions: [`${categoryLabel} ${styleLabel} 실행형`, `${categoryLabel} 문제 해결형`],
    monetization: [],
  }

  const directions = blueprint.directions.map((label) => ({
    label,
    reason: `${styleLabel} 톤과 ${prodLabel} 방식이 ${categoryLabel} 카테고리 전환 구조에 적합합니다.`,
  }))

  const fallbackMonetization = rfTopEntries(monetizationScores, 3).map(([key]) => key)
  const monetizationKeys = [...new Set([...blueprint.monetization, ...fallbackMonetization])].slice(0, 2)
  const monetizationRoutes = monetizationKeys.map((key) => ({
    key,
    label: RF_MONETIZATION_META[key]?.label || key,
    reason: RF_MONETIZATION_META[key]?.reason || '현재 성향과 연결 가능한 수익화 방식입니다.',
  }))

  return { directions, monetizationRoutes }
}

function rfBuildTitles(topCategoryKey) {
  const map = {
    beauty: ['이거 몰라서 피부 계속 뒤집어지는 거임', '광고 아니고 진짜 재구매한 이유', '모공 부각 심한 날엔 이 조합만 씀', '트러블 날 때 이 순서부터 바꿔야 함', '화장 안 뜨게 하려면 이거부터 바꿔'],
    ai_tech: ['이거 하나로 업무시간 2시간 줄였습니다', '챗GPT 쓸 때 이 프롬프트부터 바꾸세요', '자동화 초보는 이 순서로 시작하면 됩니다', 'AI툴 3개 비교해보고 남긴 결론', '실무에서 바로 먹히는 자동화 루틴 공개'],
    home_living: ['집안일 시간 줄이려면 이 동선부터 바꿔요', '정리 못하는 사람도 이 규칙이면 됩니다', '주방 정리 이거 하나로 반은 끝나요', '살림템 사기 전에 이 체크부터 하세요', '매일 지치는 집안일, 이 방식이 제일 빨랐어요'],
    finance: ['돈이 안 모이는 사람은 이 순서부터 틀렸어요', '월급 관리, 이 구조로 바꾸니 바로 달라졌어요', 'ETF 초보는 이 실수부터 막아야 합니다', '가계부 오래 못 가는 이유, 딱 하나입니다', '재테크 시작 전에 이 체크리스트 먼저 보세요'],
    professional_brand: ['전문직 계정, 조회수보다 이게 먼저입니다', '문의가 늘어나는 프로필 구조는 따로 있습니다', '상담 전환되는 콘텐츠는 이렇게 다릅니다', '회사홍보 안 먹히는 이유, 포지션부터 틀렸습니다', '신뢰를 쌓는 30초 오프닝 공식'],
    fashion: ['코디가 촌스러워 보이는 진짜 이유', '체형별로 이 비율만 바꿔도 달라집니다', '출근룩 실패 줄이는 3가지 기준', '가성비 옷도 고급져 보이는 조합', '쇼핑 전에 이 체크부터 하세요'],
    pet: ['반려견 문제행동, 이 루틴부터 바꿔보세요', '사료 바꿀 때 꼭 확인해야 할 기준', '초보 집사가 가장 많이 놓치는 포인트', '반려동물 간식, 이건 꼭 피하세요', '병원 가기 전 집에서 확인할 체크리스트'],
    cooking: ['요리 초보가 실패하는 이유, 순서가 틀렸어요', '10분 저녁, 이 조합이면 충분합니다', '자취생 식비 줄이는 레시피 루틴', '다이어트 식단, 맛없게 먹지 마세요', '주방 동선만 바꿔도 요리 속도가 달라집니다'],
    travel: ['2박3일 여행, 이 동선이면 손해 안 봅니다', '여행 예산 새는 포인트를 막는 법', '현지에서 후회 안 하는 준비 체크리스트', '항공/숙소 예약 타이밍 이렇게 잡으세요', '초보 여행자일수록 이 루트를 추천합니다'],
    self_growth: ['계획만 세우고 실패하는 이유는 이것', '꾸준함이 안 되는 사람의 공통 패턴', '작심삼일 끊는 1주 루틴 설계법', '목표 달성률을 올리는 체크포인트', '자기계발, 이 순서부터 바꾸면 됩니다'],
    fitness: ['운동 초보가 3주 안에 포기하는 진짜 이유', '체지방보다 먼저 바꿔야 하는 습관 1개', '홈트는 이 루틴부터 시작해야 오래 갑니다', '식단 실패를 줄이는 현실적인 순서', '운동 효과 안 나는 사람은 이 체크부터'],
    relationship: ['연애가 꼬일 때 대부분 여기서 틀립니다', '썸이 끊기는 사람의 대화 패턴', '갈등이 줄어드는 한 문장 습관', '관계가 멀어지기 전에 확인할 신호', '이 대화법 하나로 분위기가 달라집니다'],
    daily_life: ['하루가 계속 꼬이는 사람의 공통 루틴', '일상 생산성 올리는 현실적인 3단계', '시간이 부족한 사람일수록 먼저 바꿀 것', '지치는 일상을 가볍게 만드는 구조', '매일 반복되는 문제, 이 방식이면 줄어듭니다'],
  }
  return map[topCategoryKey] || ['초보가 가장 먼저 바꿔야 할 1가지', '전환 잘 나오는 포맷', '이 순서로 만들면 편합니다', '시작할 때 놓치면 안 되는 포인트', '수익화 속도 올리는 실전 루틴']
}

function rfComputeResult(answerMap) {
  const rawScores = rfObjectiveScore(answerMap)
  const { adjusted, notes } = rfFreeTextAdjust(rawScores, answerMap)
  const seedCategoryKeys = Array.isArray(answerMap.Q1_CATEGORY_SEED?.optionCodes)
    ? answerMap.Q1_CATEGORY_SEED.optionCodes
    : []

  const topCategories = rfTopEntries(adjusted.categoryScores, 3).map(([key, score]) => {
    const meta = RF_CATEGORY_META[key]
    const growth = Math.round((meta.conversionRate * 8 + meta.monetizationSpeed * 0.55) / 2)
    return { key, label: meta.label, score: Math.round(score), marketSummary: meta.marketSummary, growthSummary: meta.growthSummary, conversionRate: meta.conversionRate, competition: meta.competition, monetizationSpeed: meta.monetizationSpeed, marketGrowth: growth }
  })

  const topStyles = rfTopEntries(adjusted.styleScores, 3)
  const topProductions = rfTopEntries(adjusted.productionScores, 2)
  const visibilityStyle = topProductions[0]?.[0] === 'face_off' ? '비노출 또는 부분 노출 적합' : topProductions[0]?.[0] === 'face_on' ? '얼굴 노출형 진행 적합' : '부분 노출 + 보이스오버 혼합 적합'

  return {
    rawScores,
    adjustedScores: adjusted,
    topCategories,
    dominantStyleKey: topStyles[0]?.[0] || 'informative',
    dominantProductionKey: topProductions[0]?.[0] || 'face_partial',
    personaSummary: {
      visibilityStyle,
      contentStyle: `${rfStyleLabel(topStyles[0]?.[0])} 중심`,
      strength: `${topCategories[0]?.label || '핵심'} 카테고리 설득력`,
    },
    seedCategoryKeys,
    seedAligned: seedCategoryKeys.length === 0
      ? true
      : seedCategoryKeys.includes(topCategories[0]?.key),
    seedSummary: seedCategoryKeys.length === 0
      ? '초기 카테고리 선택 없이 성향/수익/제작 방식 점수로 추천을 계산했습니다.'
      : seedCategoryKeys.includes(topCategories[0]?.key)
        ? '초기 선택 카테고리와 후속 성향 점수가 같은 방향으로 수렴했습니다.'
        : '초기 선택은 반영됐지만 후속 성향/수익/제작 방식 점수가 더 강하게 작동해 최종 1순위가 재정렬되었습니다.',
    adjustmentNote: notes.length > 0 ? `자연어 보정 적용: ${notes.join(' / ')}` : '자연어 보정 없음',
    sourceNote: '시장성 문구는 업로드된 “인스타그램 13대 버티컬 시장 분석 및 수익화 전략 리포트” 핵심 수치 요약을 기반으로 구성했습니다.',
  }
}

function RecommendScreenV2() {
  const [currentIndex, setCurrentIndex] = useState(0)
  const [answers, setAnswers] = useState({})
  const [selectedCategoryKey, setSelectedCategoryKey] = useState(null)
  const [hasStarted, setHasStarted] = useState(false)
  const [isCardLeaving, setIsCardLeaving] = useState(false)
  const [pendingSelectionKey, setPendingSelectionKey] = useState(null)
  const transitionTimerRef = useRef(null)
  const selectionTimerRef = useRef(null)
  const activeQuestions = useMemo(() => RF_QUESTIONS.slice(0, 12), [])
  const isCompleted = currentIndex >= activeQuestions.length
  const currentQuestion = activeQuestions[currentIndex]
  const progress = Math.round((currentIndex / activeQuestions.length) * 100)

  const result = useMemo(() => (isCompleted ? rfComputeResult(answers) : null), [answers, isCompleted])
  const currentSavedAnswer = currentQuestion ? answers[currentQuestion.code] : null
  const currentText = currentQuestion?.type === 'free_text' ? answers[currentQuestion.code]?.text || '' : ''
  const currentMultiSelected = currentQuestion?.type === 'multi_select'
    ? (answers[currentQuestion.code]?.optionCodes || [])
    : []
  const currentLikertValue = currentQuestion?.type === 'likert' ? currentSavedAnswer?.value : null
  const currentSingleOptionCode = currentQuestion?.type === 'single_choice' ? currentSavedAnswer?.optionCode : null

  const selectedCategory = useMemo(() => {
    if (!result?.topCategories?.length) return null
    return result.topCategories.find((item) => item.key === selectedCategoryKey) || result.topCategories[0]
  }, [result, selectedCategoryKey])

  const selectedActionPlan = useMemo(() => {
    if (!result || !selectedCategory) return null
    return rfBuildActionPlanForCategory(
      selectedCategory.key,
      selectedCategory.label,
      result.dominantStyleKey,
      result.dominantProductionKey,
      result.adjustedScores.monetizationScores,
    )
  }, [result, selectedCategory])

  const selectedTitles = useMemo(() => {
    if (!selectedCategory) return []
    return rfBuildTitles(selectedCategory.key)
  }, [selectedCategory])

  const selectedCategoryNarrative = useMemo(() => {
    if (!selectedCategory) return ''
    return RF_CATEGORY_MARKET_NARRATIVE[selectedCategory.key]
      || `${selectedCategory.label} 카테고리는 현재 성향과 시장 흐름 모두에서 유리한 포지션입니다.`
  }, [selectedCategory])

  const comprehensiveSummary = useMemo(() => {
    return rfBuildComprehensiveSummary(result, selectedCategory)
  }, [result, selectedCategory])

  useEffect(() => {
    return () => {
      if (transitionTimerRef.current) {
        window.clearTimeout(transitionTimerRef.current)
      }
      if (selectionTimerRef.current) {
        window.clearTimeout(selectionTimerRef.current)
      }
    }
  }, [])

  const saveLikert = (code, value) => {
    if (isCardLeaving || pendingSelectionKey) return
    setPendingSelectionKey(`${code}:${value}`)
    setAnswers((prev) => ({ ...prev, [code]: { value } }))
    if (selectionTimerRef.current) {
      window.clearTimeout(selectionTimerRef.current)
    }
    selectionTimerRef.current = window.setTimeout(() => {
      selectionTimerRef.current = null
      advanceQuestion()
    }, 80)
  }
  const saveChoice = (code, optionCode) => {
    if (isCardLeaving || pendingSelectionKey) return
    setPendingSelectionKey(`${code}:${optionCode}`)
    setAnswers((prev) => ({ ...prev, [code]: { optionCode } }))
    if (selectionTimerRef.current) {
      window.clearTimeout(selectionTimerRef.current)
    }
    selectionTimerRef.current = window.setTimeout(() => {
      selectionTimerRef.current = null
      advanceQuestion()
    }, 80)
  }
  const saveMultiSelectToggle = (code, optionCode, maxSelect = 3) => {
    if (isCardLeaving) return
    setAnswers((prev) => {
      const existing = prev[code]?.optionCodes || []
      const exists = existing.includes(optionCode)
      const nextOptionCodes = exists
        ? existing.filter((it) => it !== optionCode)
        : existing.length >= maxSelect
          ? existing
          : [...existing, optionCode]
      return { ...prev, [code]: { optionCodes: nextOptionCodes } }
    })
  }
  const saveText = (code, text) => {
    if (isCardLeaving) return
    setAnswers((prev) => ({ ...prev, [code]: { text } }))
  }
  const transitionTo = (callback) => {
    if (isCardLeaving || transitionTimerRef.current) {
      return false
    }

    setIsCardLeaving(true)
    transitionTimerRef.current = window.setTimeout(() => {
      callback()
      setPendingSelectionKey(null)
      setIsCardLeaving(false)
      transitionTimerRef.current = null
    }, 1200)
    return true
  }
  const advanceQuestion = () => {
    transitionTo(() => setCurrentIndex((prev) => prev + 1))
  }
  const goPreviousQuestion = () => {
    if (currentIndex <= 0 || isCardLeaving || pendingSelectionKey) return
    setPendingSelectionKey(null)
    transitionTo(() => setCurrentIndex((prev) => Math.max(0, prev - 1)))
  }
  const startQuestions = () => {
    transitionTo(() => setHasStarted(true))
  }
  const restart = () => {
    if (transitionTimerRef.current) {
      window.clearTimeout(transitionTimerRef.current)
      transitionTimerRef.current = null
    }
    if (selectionTimerRef.current) {
      window.clearTimeout(selectionTimerRef.current)
      selectionTimerRef.current = null
    }
    setAnswers({})
    setCurrentIndex(0)
    setSelectedCategoryKey(null)
    setHasStarted(false)
    setIsCardLeaving(false)
    setPendingSelectionKey(null)
  }

  return (
    <main
      className="hk-brand min-h-screen bg-[#0B0D12] px-6 py-10 text-[#F3F4F6]"
      style={{
        fontFamily: 'Pretendard, "Noto Sans KR", "Apple SD Gothic Neo", sans-serif',
        backgroundImage: 'radial-gradient(circle at 15% 15%, rgba(148,163,184,0.16) 0%, rgba(148,163,184,0) 28%), radial-gradient(circle at 85% 18%, rgba(71,85,105,0.18) 0%, rgba(71,85,105,0) 28%), linear-gradient(180deg, #0B0D12 0%, #0F1219 100%)',
      }}
    >
      <div className="mx-auto max-w-[1120px]">
        <div className="flex items-center justify-start">
          <a href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-[#D1D5DB]">
            <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4"><path d="M11.67 4.17 5.84 10l5.83 5.83" fill="none" stroke="currentColor" strokeWidth="1.67" strokeLinecap="round" strokeLinejoin="round" /></svg>
            홈으로
          </a>
        </div>

        {!isCompleted ? (
          <section className="mt-12 flex flex-col items-center">
            <div className="mb-5 w-full max-w-[920px]">
              <div className="flex items-center justify-between text-xs font-semibold text-[#9CA3AF]">
                <span>진행률</span>
                <span>{hasStarted ? `${currentIndex + 1} / ${activeQuestions.length}` : '0 / 12'}</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#1E2432]">
                <div
                  className="h-full rounded-full bg-[linear-gradient(90deg,#CBD5E1_0%,#F8FAFC_100%)] transition-all duration-300"
                  style={{ width: hasStarted ? `${Math.max(4, progress)}%` : '0%' }}
                />
              </div>
            </div>
            <div
              key={hasStarted ? `question-${currentIndex}` : 'intro'}
              className={`recommend-card-enter w-full max-w-[920px] rounded-[28px] border border-[#2F3543] bg-[#12151D]/96 p-7 shadow-[0_18px_50px_rgba(0,0,0,0.38)] backdrop-blur-xl transition-opacity duration-[1200ms] ease-[cubic-bezier(0.16,1,0.3,1)] md:p-9 ${
                isCardLeaving ? 'opacity-0' : 'opacity-100'
              }`}
            >
              {!hasStarted ? (
                <div className="flex min-h-[320px] flex-col items-center justify-center text-center">
                  <div className="inline-flex rounded-full border border-[#374151] bg-[#171B24] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D1D5DB]">
                    Content Direction Fit
                  </div>
                  <h1 className="mt-6 text-[34px] font-bold leading-[1.2] tracking-[-0.03em] text-[#F8FAFC] md:text-[42px]">
                    내 콘텐츠 방향 추천받기
                  </h1>
                  <p className="mt-4 text-base leading-7 text-[#9CA3AF]">
                    12문항으로 내 콘텐츠 방향을 찾을 수 있어요 :)
                  </p>
                  <div className="mt-10 flex flex-wrap justify-center gap-3">
                    <a href="/" className="inline-flex h-12 items-center justify-center rounded-full border border-[#3A414F] bg-[#171B24] px-6 text-sm font-semibold text-[#E5E7EB] transition hover:bg-[#1D2330]">
                      뒤로가기
                    </a>
                    <button type="button" onClick={startQuestions} disabled={isCardLeaving} className="btn-solid-contrast inline-flex h-12 items-center justify-center rounded-full px-7 text-sm font-semibold transition hover:bg-white disabled:cursor-default disabled:opacity-60">
                      시작하기
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      {currentIndex > 0 ? (
                        <button
                          type="button"
                          onClick={goPreviousQuestion}
                          disabled={isCardLeaving || Boolean(pendingSelectionKey)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#374151] bg-[#171B24] px-3 text-xs font-semibold text-[#D1D5DB] transition hover:border-[#94A3B8] hover:bg-[#1D2330] disabled:cursor-default disabled:opacity-50"
                        >
                          <svg viewBox="0 0 20 20" aria-hidden="true" className="h-3.5 w-3.5"><path d="M12.5 4.17 6.67 10l5.83 5.83" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                          이전 질문
                        </button>
                      ) : null}
                      <div className="inline-flex rounded-full border border-[#374151] bg-[#171B24] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D1D5DB]">
                        Q{currentIndex + 1} / {activeQuestions.length}
                      </div>
                    </div>
                  </div>
                  <h2 className="mt-6 text-[28px] font-bold leading-[1.3] tracking-[-0.03em] text-[#F8FAFC] md:text-[34px]">{currentQuestion.title}</h2>
                  <p className="mt-3 text-base leading-7 text-[#9CA3AF]">{currentQuestion.subtitle}</p>

                  {currentQuestion.type === 'multi_select' && (
                    <div className="mt-8">
                      <div className="mb-4 text-xs font-semibold text-[#9CA3AF]">
                        현재 선택: {currentMultiSelected.length} / {currentQuestion.maxSelect || 3}
                      </div>
                      <div className="grid gap-3 md:grid-cols-2">
                        {currentQuestion.options.map((option) => {
                          const selected = currentMultiSelected.includes(option.code)
                          const reachedMax = !selected && currentMultiSelected.length >= (currentQuestion.maxSelect || 3)
                          return (
                            <button
                              key={option.code}
                              type="button"
                              onClick={() => saveMultiSelectToggle(currentQuestion.code, option.code, currentQuestion.maxSelect || 3)}
                              disabled={isCardLeaving || reachedMax}
                              className={`rounded-2xl border px-4 py-4 text-left transition ${
                                selected
                                  ? 'border-[#34D399] bg-[#10231B]'
                                  : 'border-[#2F3543] bg-[#171B24] hover:border-[#94A3B8] hover:bg-[#1D2330]'
                              } ${isCardLeaving || reachedMax ? 'cursor-not-allowed opacity-55' : ''}`}
                            >
                              <div className="flex items-center justify-between gap-3">
                                <div className="text-base font-semibold text-[#F8FAFC]">{option.label}</div>
                                {selected ? (
                                  <svg viewBox="0 0 20 20" aria-hidden="true" className="h-5 w-5 shrink-0 text-[#34D399]">
                                    <path d="m4.17 10.42 3.33 3.33 8.33-8.33" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                  </svg>
                                ) : null}
                              </div>
                              <div className="mt-1 text-xs leading-6 text-[#9CA3AF]">{option.description}</div>
                            </button>
                          )
                        })}
                      </div>
                      <div className="mt-6 flex justify-end">
                        <button type="button" onClick={advanceQuestion} disabled={isCardLeaving} className="btn-solid-contrast inline-flex h-11 items-center justify-center rounded-full px-5 text-sm font-semibold transition hover:bg-white disabled:cursor-default disabled:opacity-60">
                          다음으로
                        </button>
                      </div>
                    </div>
                  )}

                  {currentQuestion.type === 'likert' && (
                    <div className="mt-8 grid gap-3">
                      {RF_LIKERT_OPTIONS.map((option) => {
                        const selectionKey = `${currentQuestion.code}:${option.value}`
                        const selected = pendingSelectionKey === selectionKey || (!pendingSelectionKey && currentLikertValue === option.value)
                        return (
                        <button
                          key={selectionKey}
                          type="button"
                          onClick={() => saveLikert(currentQuestion.code, option.value)}
                          disabled={isCardLeaving || Boolean(pendingSelectionKey)}
                          className={`rounded-2xl border px-5 py-4 text-left text-sm font-semibold transition ${
                            selected
                              ? 'border-[#34D399] bg-[#10231B] text-[#ECFDF5]'
                              : 'border-[#2F3543] bg-[#171B24] text-[#E5E7EB] hover:border-[#94A3B8] hover:bg-[#1D2330]'
                          } ${isCardLeaving || pendingSelectionKey ? 'cursor-default' : ''}`}
                        >
                          <span className="flex items-center justify-between gap-4">
                            <span>{option.label}</span>
                            {selected ? (
                              <svg viewBox="0 0 20 20" aria-hidden="true" className="h-5 w-5 shrink-0 text-[#34D399]">
                                <path d="m4.17 10.42 3.33 3.33 8.33-8.33" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                            ) : null}
                          </span>
                        </button>
                        )
                      })}
                    </div>
                  )}

                  {currentQuestion.type === 'single_choice' && (
                    <div className="mt-8 grid gap-4 md:grid-cols-2">
                      {currentQuestion.options.map((option, index) => {
                        const selectionKey = `${currentQuestion.code}:${option.code}`
                        const selected = pendingSelectionKey === selectionKey || (!pendingSelectionKey && currentSingleOptionCode === option.code)
                        return (
                        <button
                          key={option.code}
                          type="button"
                          onClick={() => saveChoice(currentQuestion.code, option.code)}
                          disabled={isCardLeaving || Boolean(pendingSelectionKey)}
                          className={`group rounded-[22px] border p-5 text-left transition ${
                            selected
                              ? 'border-[#34D399] bg-[#10231B]'
                              : 'border-[#2F3543] bg-[#171B24] hover:border-[#94A3B8] hover:bg-[#1D2330]'
                          } ${isCardLeaving || pendingSelectionKey ? 'cursor-default' : ''}`}
                        >
                          <div className="flex items-start justify-between gap-4">
                            <div>
                              <div className="flex items-center gap-3">
                                <span className={`inline-flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold ${
                                  selected ? 'bg-[#123C2D] text-[#A7F3D0]' : 'bg-[#1E2432] text-[#E5E7EB]'
                                }`}>{String.fromCharCode(65 + index)}</span>
                                <h3 className="text-lg font-bold text-[#F8FAFC]">{option.label}</h3>
                              </div>
                              <p className="mt-3 text-sm leading-6 text-[#9CA3AF]">{option.description}</p>
                            </div>
                            {selected ? (
                              <svg viewBox="0 0 20 20" aria-hidden="true" className="mt-1 h-5 w-5 shrink-0 text-[#34D399]">
                                <path d="m4.17 10.42 3.33 3.33 8.33-8.33" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                            ) : (
                              <svg viewBox="0 0 20 20" aria-hidden="true" className="mt-1 h-5 w-5 shrink-0 text-[#94A3B8] transition group-hover:text-[#E2E8F0]"><path d="M7.5 4.17 13.33 10 7.5 15.83" fill="none" stroke="currentColor" strokeWidth="1.67" strokeLinecap="round" strokeLinejoin="round" /></svg>
                            )}
                          </div>
                        </button>
                        )
                      })}
                    </div>
                  )}

                  {currentQuestion.type === 'free_text' && (
                    <div className="mt-8">
                      <textarea value={currentText} onChange={(event) => saveText(currentQuestion.code, event.target.value)} placeholder={currentQuestion.placeholder} className="h-44 w-full resize-none rounded-2xl border border-[#374151] bg-[#171B24] px-4 py-4 text-sm text-[#F8FAFC] outline-none transition focus:border-[#CBD5E1] placeholder:text-[#6B7280]" />
                      <div className="mt-6 flex justify-end gap-2">
                        <button type="button" onClick={advanceQuestion} disabled={isCardLeaving} className="inline-flex h-11 items-center justify-center rounded-full border border-[#3A414F] bg-[#12151D] px-5 text-sm font-semibold text-[#CBD5E1] transition hover:bg-[#1D2330] disabled:cursor-default disabled:opacity-60">건너뛰기</button>
                        <button type="button" onClick={advanceQuestion} disabled={isCardLeaving || currentText.trim().length === 0} className="btn-solid-contrast inline-flex h-11 items-center justify-center rounded-full px-5 text-sm font-semibold transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-50">다음으로</button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
        ) : (
          <section className="mt-12 grid gap-8">
            <div className="rounded-[36px] border border-[#2F3543] bg-[#12151D] p-8 shadow-[0_18px_50px_rgba(0,0,0,0.38)] md:p-10">
              <div className="inline-flex rounded-full border border-[#374151] bg-[#171B24] px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D1D5DB]">Recommendation Result</div>
              <h1 className="mt-5 text-[42px] font-bold leading-[1.15] tracking-[-0.03em] text-[#F8FAFC]">{selectedCategory ? `추천 카테고리: ${selectedCategory.label}` : '추천 결과'}</h1>
              <p className="mt-4 max-w-[840px] text-base leading-8 text-[#9CA3AF]">{comprehensiveSummary}</p>
              <div className="mt-3 max-w-[840px] rounded-xl border border-[#2F3543] bg-[#171B24] px-4 py-3 text-sm leading-7 text-[#AEB6C5]">
                <span className="font-semibold text-[#E5E7EB]">초기 선택 반영:</span> {result.seedSummary}
              </div>
            </div>

            <div className="grid gap-8 lg:grid-cols-[1fr_1fr]">
              <article className="rounded-[32px] border border-[#2F3543] bg-[#12151D] p-8 shadow-[0_18px_50px_rgba(0,0,0,0.32)]">
                <div className="text-sm font-semibold uppercase tracking-[0.16em] text-[#CBD5E1]">Top Categories</div>
                <div className="mt-5 space-y-4">
                  {result.topCategories.map((item, index) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setSelectedCategoryKey(item.key)}
                      className={`w-full rounded-2xl border p-4 text-left transition ${
                        selectedCategory?.key === item.key
                          ? 'border-[#93C5FD] bg-[#162033] shadow-[0_0_0_1px_rgba(147,197,253,0.28)]'
                          : 'border-[#2F3543] bg-[#171B24] hover:border-[#4B5563] hover:bg-[#1C2230]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-4">
                        <div><div className="text-xs font-semibold text-[#CBD5E1]">#{index + 1} 추천</div><div className="mt-1 text-xl font-bold text-[#F8FAFC]">{item.label}</div></div>
                        <div className="rounded-full border border-[#374151] bg-[#12151D] px-3 py-1 text-sm font-bold text-[#F8FAFC]">{item.score}점</div>
                      </div>
                      <p className="mt-3 text-sm leading-6 text-[#AEB6C5]">{item.marketSummary}</p>
                      <p className="mt-1 text-xs leading-6 text-[#9CA3AF]">{item.growthSummary}</p>
                      <div className="mt-4 grid grid-cols-2 gap-2 text-xs text-[#D1D5DB] md:grid-cols-4">
                        <div className="rounded-lg border border-[#2F3543] bg-[#12151D] px-2 py-2">성장성 {rfGrowthLevel(item.marketGrowth)}</div>
                        <div className="rounded-lg border border-[#2F3543] bg-[#12151D] px-2 py-2">전환률 {rfConversionLevel(item.conversionRate)}</div>
                        <div className="rounded-lg border border-[#2F3543] bg-[#12151D] px-2 py-2">경쟁 {rfCompetitionLevel(item.competition)}</div>
                        <div className="rounded-lg border border-[#2F3543] bg-[#12151D] px-2 py-2">수익화 {rfMonetizationLevel(item.monetizationSpeed)}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </article>

              <article className="rounded-[32px] border border-[#2F3543] bg-[#12151D] p-8 shadow-[0_18px_50px_rgba(0,0,0,0.32)]">
                <div className="text-sm font-semibold uppercase tracking-[0.16em] text-[#CBD5E1]">Action Plan</div>
                <h2 className="mt-4 text-[24px] font-bold text-[#F8FAFC]">{selectedCategory ? `${selectedCategory.label} 콘텐츠 방향 + 수익 루트` : '콘텐츠 방향 + 수익 루트'}</h2>
                <div className="mt-5 space-y-3">
                  {selectedActionPlan?.directions.map((direction, index) => (
                    <div key={`${direction.label}-${index}`} className="rounded-xl border border-[#2F3543] bg-[#171B24] p-4">
                      <div className="text-sm font-semibold text-[#F8FAFC]">{direction.label}</div>
                      <div className="mt-1 text-xs leading-6 text-[#AEB6C5]">{direction.reason}</div>
                    </div>
                  ))}
                </div>
                <div className="mt-6 space-y-3">
                  {selectedActionPlan?.monetizationRoutes.map((route) => (
                    <div key={route.key} className="rounded-xl border border-[#2F3543] bg-[#171B24] p-4">
                      <div className="text-sm font-semibold text-[#F8FAFC]">{route.label}</div>
                      <div className="mt-1 text-xs leading-6 text-[#AEB6C5]">{route.reason}</div>
                    </div>
                  ))}
                </div>
                <div className="mt-6 rounded-xl border border-[#2F3543] bg-[#171B24] p-4">
                  <div className="text-sm font-semibold text-[#F8FAFC]">페르소나 요약</div>
                  <div className="mt-2 text-xs leading-6 text-[#AEB6C5]">노출 성향: {result.personaSummary.visibilityStyle}</div>
                  <div className="text-xs leading-6 text-[#AEB6C5]">콘텐츠 타입: {result.personaSummary.contentStyle}</div>
                  <div className="text-xs leading-6 text-[#AEB6C5]">강점: {selectedCategory ? `${selectedCategory.label} 카테고리 설득력` : result.personaSummary.strength}</div>
                </div>
              </article>
            </div>

            <article className="rounded-[32px] border border-[#2F3543] bg-[#12151D] p-8 shadow-[0_18px_50px_rgba(0,0,0,0.32)]">
              <div className="text-sm font-semibold uppercase tracking-[0.16em] text-[#CBD5E1]">Why Start Now</div>
              <h2 className="mt-4 text-[24px] font-bold text-[#F8FAFC]">지금 바로 인스타를 시작해야 하는 이유</h2>
              <div className="mt-4 space-y-2">
                {RF_INSTAGRAM_WHY_NOW.map((line, index) => (
                  <p key={`why-now-${index}`} className="text-sm leading-7 text-[#AEB6C5]">{line}</p>
                ))}
              </div>
              <div className="mt-7 rounded-2xl border border-[#2F3543] bg-[#171B24] p-5">
                <div className="text-xs font-semibold uppercase tracking-[0.14em] text-[#CBD5E1]">선택 카테고리 시장성</div>
                <h3 className="mt-2 text-lg font-bold text-[#F8FAFC]">{selectedCategory?.label} 카테고리가 유리한 이유</h3>
                <p className="mt-3 whitespace-pre-line text-sm leading-7 text-[#AEB6C5]">{selectedCategoryNarrative}</p>
              </div>
            </article>

            <article className="rounded-[32px] border border-[#2F3543] bg-[#12151D] p-8 shadow-[0_18px_50px_rgba(0,0,0,0.32)]">
              <div className="text-sm font-semibold uppercase tracking-[0.16em] text-[#CBD5E1]">추천 제목 5개</div>
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {selectedTitles.map((title, index) => (
                  <div key={`${title}-${index}`} className="rounded-xl border border-[#2F3543] bg-[#171B24] px-4 py-3 text-sm text-[#E5E7EB]">{title}</div>
                ))}
              </div>
              <div className="mt-7 flex flex-wrap justify-center gap-3">
                <button type="button" onClick={restart} className="inline-flex h-[52px] items-center justify-center rounded-full border border-[#3A414F] bg-[#171B24] px-7 text-sm font-semibold text-[#E5E7EB] transition hover:bg-[#1D2330]">다시진단하기</button>
                <a href="/studio" className="btn-solid-contrast inline-flex h-[52px] items-center justify-center rounded-full px-7 text-sm font-semibold shadow-[0_12px_30px_rgba(0,0,0,0.35)] transition hover:bg-white">분석시작해보기</a>
              </div>
            </article>
          </section>
        )}
      </div>
    </main>
  )
}

// returnTo: the studio page a signed-out visitor opened (a plan, a page of the studio). After signing in they land
// back on it instead of the studio's first page. Google sign-in leaves through /analyze, so the page is kept in
// session storage for the studio to reopen (see StudioShell).
function LoginScreen({ returnTo = '' }) {
  const { login, isLoggedIn, isAuthReady } = useAppState()
  const postAuthRedirectPath = returnTo || getPostAuthRedirectPath('/studio')

  useEffect(() => {
    if (returnTo) setPostAuthRedirectPath(returnTo)
  }, [returnTo])

  useEffect(() => {
    if (isAuthReady && isLoggedIn) {
      if (returnTo) consumePostAuthRedirectPath()
      window.location.replace(postAuthRedirectPath)
    }
  }, [isAuthReady, isLoggedIn, postAuthRedirectPath, returnTo])

  if (isAuthReady && isLoggedIn) {
    return null
  }

  return (
    <AuthScreen
      mode="login"
      title="HookAI 로그인"
      subtitle="한 번의 분석으로, 전략은 더 선명하게."
      primaryLabel="로그인"
      secondaryHref="/signup"
      secondaryLabel="회원가입"
      onSubmit={login}
      {...(returnTo ? { redirectAfterSubmit: false, authRedirectPath: '/analyze' } : {})}
    />
  )
}

function SignupScreen() {
  const { signup, isLoggedIn, isAuthReady } = useAppState()

  useEffect(() => {
    if (isAuthReady && isLoggedIn) {
      window.location.replace('/studio')
    }
  }, [isAuthReady, isLoggedIn])

  if (isAuthReady && isLoggedIn) {
    return null
  }

  return (
    <AuthScreen
      mode="signup"
      title="HookAI 시작하기"
      subtitle="좋은 레퍼런스를, 실행 가능한 전략으로."
      primaryLabel="회원가입"
      secondaryHref="/login"
      secondaryLabel="로그인"
      onSubmit={signup}
    />
  )
}

function formatDate(value) {
  if (!value) {
    return ''
  }

  try {
    return new Intl.DateTimeFormat('ko-KR', {
      month: 'long',
      day: 'numeric',
    }).format(new Date(value))
  } catch {
    return ''
  }
}

function PurchaseScreen() {
  const {
    login,
    isLoggedIn,
    isAuthReady,
    entitlementStatus,
    isEntitlementReady,
    refreshEntitlement,
    applyCoupon,
  } = useAppState()
  const [couponCode, setCouponCode] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [appliedCouponBenefit, setAppliedCouponBenefit] = useState(null)
  const [appliedCouponCode, setAppliedCouponCode] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isCheckoutSubmitting, setIsCheckoutSubmitting] = useState(false)
  const [selectedPlanId, setSelectedPlanId] = useState('student')
  const couponInputRef = useRef(null)
  const forcedEntitlementRefreshKeyRef = useRef('')

  useEffect(() => {
    if (isAuthReady && isLoggedIn && isEntitlementReady && !entitlementStatus) {
      void refreshEntitlement()
    }
  }, [entitlementStatus, isAuthReady, isEntitlementReady, isLoggedIn, refreshEntitlement])

  useEffect(() => {
    if (!isAuthReady || !isLoggedIn || !isEntitlementReady || !entitlementStatus) {
      return
    }

    const refreshKey = entitlementStatus?.entitlement?.id || 'no-entitlement'
    if (forcedEntitlementRefreshKeyRef.current === refreshKey) {
      return
    }
    forcedEntitlementRefreshKeyRef.current = refreshKey

    void refreshEntitlement({ silent: true, forceRefresh: true })
  }, [entitlementStatus, entitlementStatus?.entitlement?.id, isAuthReady, isEntitlementReady, isLoggedIn, refreshEntitlement])

  if (!isAuthReady) {
    return (
      <main className="hk-brand relative flex min-h-screen items-center justify-center overflow-hidden px-5 py-10 text-[#F3F4F6]" style={FABRIC_DARK_BACKGROUND}>
        <FabricBackgroundOverlay />
        <div className="relative z-10 rounded-[28px] border border-[#2F3543] bg-[#12151D]/90 px-6 py-5 text-sm text-[#AEB6C5]">
          쿠폰 페이지를 준비하는 중...
        </div>
      </main>
    )
  }

  if (!isLoggedIn) {
    return (
      <AuthScreen
        mode="login"
        title="쿠폰 등록"
        subtitle="로그인 후 쿠폰을 입력하고 바로 시작할 수 있어요."
        primaryLabel="로그인"
        secondaryHref="/signup"
        secondaryLabel="회원가입"
        redirectAfterSubmit={false}
        authRedirectPath="/purchase"
        onSubmit={async (credentials) => {
          setPostAuthRedirectPath('/purchase')
          const result = await login(credentials)
          setPostAuthRedirectPath('/purchase')
          return {
            ...result,
            nextPath: '/purchase',
          }
        }}
      />
    )
  }

  if (!isEntitlementReady || !entitlementStatus) {
    return (
      <main className="hk-brand relative flex min-h-screen items-center justify-center overflow-hidden px-5 py-10 text-[#F3F4F6]" style={FABRIC_DARK_BACKGROUND}>
        <FabricBackgroundOverlay />
        <div className="relative z-10 rounded-[28px] border border-[#2F3543] bg-[#12151D]/90 px-6 py-5 text-sm text-[#AEB6C5]">
          플랜 정보를 불러오는 중...
        </div>
      </main>
    )
  }

  const handleFocusCoupon = () => {
    couponInputRef.current?.focus()
    couponInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  const handleSelectPlan = (planId) => {
    setSelectedPlanId(planId)
    setError('')
    setSuccess('')
    setAppliedCouponBenefit(null)
    setAppliedCouponCode('')
    handleFocusCoupon()
  }

  const handleApplyCoupon = async () => {
    try {
      setIsSubmitting(true)
      setError('')
      setSuccess('')
      setAppliedCouponBenefit(null)
      setAppliedCouponCode('')

      const normalizedCouponCode = couponCode.trim().toUpperCase()
      if (!normalizedCouponCode) {
        throw new Error('쿠폰 코드를 입력해주세요.')
      }

      const appliedBenefit = normalizedCouponCode.includes('CHALLENGE')
        ? {
            label: '챌린지 쿠폰',
            description: '1개월 무제한 챌린지 혜택을 적용합니다.',
          }
        : normalizedCouponCode.includes('INSTACAMPUS')
        ? {
            label: '수강생 쿠폰',
            description: '수강생 전용 혜택을 적용합니다.',
          }
        : normalizedCouponCode.includes('OPENBETA')
          ? {
              label: '오픈베타 쿠폰',
              description: '오픈베타 혜택을 적용합니다.',
            }
          : {
              label: '쿠폰',
              description: '입력한 쿠폰 혜택을 적용합니다.',
            }

      setAppliedCouponBenefit(appliedBenefit)
      setAppliedCouponCode(normalizedCouponCode)
      setSuccess(`${appliedBenefit.label}이 입력되었습니다. 아래 버튼을 누르면 혜택을 적용하고 시작합니다.`)
    } catch (nextError) {
      setError(nextError.message || '쿠폰 적용에 실패했습니다.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCancelCoupon = () => {
    setError('')
    setSuccess('')
    setAppliedCouponBenefit(null)
    setAppliedCouponCode('')
    couponInputRef.current?.focus()
  }

  const handleCheckout = async () => {
    try {
      setIsCheckoutSubmitting(true)
      setError('')

      if (!appliedCouponCode) {
        throw new Error('먼저 쿠폰을 적용해주세요.')
      }

      const status = await applyCoupon(appliedCouponCode)
      const planLabel = status?.entitlement?.planType === 'challenge'
        ? '챌린지 1개월 무제한 이용권'
        : status?.entitlement?.planType === 'student'
          ? '수강생 3개월 이용권'
          : '오픈베타 7일 이용권'
      setSuccess(`${planLabel}이 활성화되었습니다.`)
      window.location.replace('/studio')
    } catch (nextError) {
      setError(nextError.message || '결제 처리에 실패했습니다.')
    } finally {
      setIsCheckoutSubmitting(false)
    }
  }

  const planCards = [
    {
      id: 'beta',
      title: 'LITE',
      price: '22,000원',
      priceSuffix: '/월',
      description: '숏폼 입문자를 위한 기초 팩',
      detail: '아이디어 검증과 첫 성과를 만드는 가벼운 스타트 플랜',
      buttonLabel: '준비 중',
      disabled: true,
      benefits: [
        '레퍼런스 정밀 분석 무제한',
        'AI 점수 피드백 무제한',
        'AI 코파일럿 대화 무제한',
      ],
    },
    {
      id: 'student',
      title: 'Plus',
      price: '55,000원',
      priceSuffix: '/월',
      description: '수익화 가속을 위한 추천 플랜',
      detail: '콘텐츠 운영과 실험을 본격적으로 확장하는 베스트 밸런스',
      buttonLabel: '시작하기',
      disabled: false,
      featured: true,
      benefits: [
        '레퍼런스 정밀 분석 무제한',
        'AI 점수 피드백 무제한',
        'AI 코파일럿 대화 무제한',
      ],
    },
    {
      id: 'pro',
      title: 'Pro',
      price: '275,000원',
      priceSuffix: '/월',
      description: '대행사 및 전문 크리에이터 전용',
      detail: '대량 운영, 빠른 응답, 우선 자원을 원하는 팀을 위한 플랜',
      buttonLabel: '준비 중',
      disabled: true,
      benefits: [
        '레퍼런스 정밀 분석 무제한',
        'AI 점수 피드백 및 코파일럿 대화 무제한',
        '최우선 서버 할당 및 전용 로직 적용',
      ],
    },
  ]
  const selectedPlan = planCards.find((plan) => plan.id === selectedPlanId) || planCards[1]
  const isCouponApplied = Boolean(success)

  return (
    <main className="hk-brand relative min-h-screen overflow-y-auto bg-[#0F1117] px-6 py-12 text-[#F3F4F6] md:px-12 md:py-16">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_at_top,rgba(250,249,246,0.08),rgba(15,17,23,0)_68%)]" />
      <div className="relative z-10 mx-auto w-full max-w-[1280px]">
        <header className="text-center">
          <div className="inline-flex text-xs font-semibold uppercase tracking-[0.42em] text-[#AEB6C5]">
            Pricing
          </div>
          <h1 className="mt-6 text-[32px] font-semibold tracking-[-0.04em] text-[#FAF9F6] md:text-[52px]">
            Hook AI 플랜 업그레이드
          </h1>
          <p className="mx-auto mt-4 max-w-[720px] text-sm leading-6 text-[#AFAEAC] md:text-base">
            숏폼 성장을 위한 분석, 피드백, 코파일럿 경험을 사용량에 맞게 선택하세요.
          </p>
        </header>

        <section className="mx-auto mt-10 grid max-w-[1120px] gap-6 md:grid-cols-2 xl:grid-cols-3">
          {planCards.map((plan) => {
            const isSelected = selectedPlanId === plan.id
            const isDisabled = Boolean(plan.disabled)

            return (
            <article
              key={plan.id}
              role={isDisabled ? undefined : 'button'}
              tabIndex={isDisabled ? -1 : 0}
              aria-pressed={isSelected}
              aria-disabled={isDisabled}
              onClick={() => {
                if (!isDisabled) {
                  handleSelectPlan(plan.id)
                }
              }}
              onKeyDown={(event) => {
                if (!isDisabled && (event.key === 'Enter' || event.key === ' ')) {
                  event.preventDefault()
                  handleSelectPlan(plan.id)
                }
              }}
              className={`flex min-h-[470px] flex-col rounded-[22px] border bg-[#1D1F23] p-6 transition ${
                isDisabled
                  ? 'cursor-not-allowed opacity-45 grayscale'
                  : 'cursor-pointer hover:border-[#525864] hover:bg-[#22252B]'
              } ${
                isSelected
                  ? 'border-[#FAF9F6] shadow-[0_0_0_1px_rgba(250,249,246,0.42),0_24px_70px_rgba(0,0,0,0.28)]'
                  : 'border-[#3A3D43]'
              }`}
            >
              <div className="flex items-start justify-between gap-4">
                <h2 className="text-[25px] font-semibold tracking-[-0.03em] text-[#FAF9F6]">{plan.title}</h2>
                {plan.featured || isSelected ? (
                  <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                    isSelected
                      ? 'border-[#FAF9F6]/70 bg-[#FAF9F6] text-[#0F1117]'
                      : 'border-[#4B5563] bg-[#2A2D33] text-[#D1D5DB]'
                  }`}>
                    {isSelected ? '선택됨' : '추천'}
                  </span>
                ) : null}
              </div>

              <div className="mt-6 flex min-h-[54px] items-end gap-2">
                <div className="text-[42px] font-semibold tracking-[-0.06em] text-[#FAF9F6]">
                  {plan.price}
                </div>
                <span className="mb-2 text-sm font-semibold text-[#AFAEAC]">{plan.priceSuffix}</span>
              </div>
              <p className="mt-6 text-[16px] font-semibold leading-6 text-[#F3F4F6]">
                {plan.description}
              </p>
              <p className="mt-3 min-h-[48px] text-sm leading-6 text-[#AFAEAC]">{plan.detail}</p>

              <button
                type="button"
                disabled={isDisabled}
                onClick={(event) => {
                  event.stopPropagation()
                  if (!isDisabled) {
                    handleSelectPlan(plan.id)
                  }
                }}
                className="mt-7 flex h-[48px] w-full items-center justify-center rounded-full border border-[#3A3D43] bg-transparent text-sm font-semibold text-[#FAF9F6] transition hover:bg-[#282B31] disabled:cursor-not-allowed disabled:text-[#868584] disabled:hover:bg-transparent"
              >
                {plan.buttonLabel}
              </button>

              <div className="mt-8 space-y-4">
                {plan.benefits.map((benefit) => (
                  <div key={benefit} className="flex items-start gap-3 text-[14px] leading-6 text-[#D7D7D7]">
                    <span className="mt-1 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-[#6B7280] text-[9px] text-[#FAF9F6]">
                      ✓
                    </span>
                    <span>{benefit}</span>
                  </div>
                ))}
              </div>
            </article>
            )
          })}
        </section>

        <section className="mx-auto mt-8 max-w-[760px] rounded-[28px] border border-[#223044] bg-[#111111] p-5 shadow-[0_22px_70px_rgba(0,0,0,0.42)] md:p-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-xs font-semibold uppercase tracking-[0.32em] text-[#AEB6C5]">Checkout</div>
              <h2 className="mt-3 text-[24px] font-semibold tracking-[-0.04em] text-[#FAF9F6] md:text-[30px]">
                {selectedPlan.title} 플랜 시작하기
              </h2>
            </div>
            <span className="rounded-full border border-[#3A3D43] bg-[#1D1F23] px-4 py-1.5 text-xs font-semibold text-[#D1D5DB]">
              월간 이용권
            </span>
          </div>

          <div className="mt-6 rounded-[22px] border border-[#2E2E2E] bg-[#0B0B0B] p-4 md:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h3 className="text-[20px] font-semibold tracking-[-0.03em] text-[#FAF9F6]">
                  Hook AI {selectedPlan.title}
                </h3>
                <p className="mt-2 text-sm leading-6 text-[#AEB6C5]">{selectedPlan.description}</p>
              </div>
              <div className="text-sm font-semibold text-[#AEB6C5]">월 정기 결제</div>
            </div>

            <div className="mt-6">
              <label className="text-sm font-semibold text-[#FAF9F6]" htmlFor="coupon-code">쿠폰 번호</label>
              <div className="mt-3 flex flex-col gap-3 md:flex-row md:items-center">
                <input
                  id="coupon-code"
                  ref={couponInputRef}
                  value={couponCode}
                  onChange={(event) => {
                    setCouponCode(event.target.value.toUpperCase())
                    setError('')
                    setSuccess('')
                    setAppliedCouponBenefit(null)
                    setAppliedCouponCode('')
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      void handleApplyCoupon()
                    }
                  }}
                  placeholder="예: PIONEER_PASS"
                  className="h-[52px] min-w-0 flex-1 rounded-[15px] border border-[#334155] bg-[#171717] px-4 text-sm font-semibold tracking-[0.04em] text-[#FAF9F6] outline-none transition placeholder:text-[#8E97A6] focus:border-[#FAF9F6]"
                />
                <button
                  type="button"
                  onClick={() => {
                    void handleApplyCoupon()
                  }}
                  disabled={isSubmitting}
                  className="h-[52px] shrink-0 rounded-[15px] bg-[#FAF9F6] px-7 text-sm font-bold text-[#0F1117] transition hover:bg-[#E5E7EB] disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {isSubmitting ? '적용 중' : '적용'}
                </button>
              </div>
            </div>

            <div className="mt-5 rounded-[20px] border border-[#2E2E2E] bg-[#141414] p-4 md:p-5">
              <div className="flex items-center justify-between gap-4 text-sm">
                <span className="font-semibold text-[#AEB6C5]">기본 요금</span>
                <span className={`font-semibold text-[#FAF9F6] ${isCouponApplied ? 'text-[#F87171] line-through' : ''}`}>
                  {selectedPlan.price}
                </span>
              </div>
              {isCouponApplied ? (
                <div className="mt-3 flex items-start justify-between gap-4 text-sm">
                  <div>
                    <div className="font-semibold text-[#34D399]">
                      -{selectedPlan.price} ({appliedCouponBenefit?.label || '쿠폰 할인'})
                    </div>
                    <div className="mt-1 text-xs leading-5 text-[#86EFAC]">
                      {appliedCouponBenefit?.description || '쿠폰 혜택이 적용되었습니다.'}
                    </div>
                  </div>
                  <span className="shrink-0 font-semibold text-[#34D399]">적용됨</span>
                </div>
              ) : null}

              <div className="my-4 h-px bg-[#2E2E2E]" />

              <div className="flex items-end justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-[#AEB6C5]">최종 결제 금액</div>
                  <p className="mt-2 text-xs leading-5 text-[#8E97A6]">쿠폰 적용 후 바로 분석을 시작할 수 있습니다.</p>
                </div>
                <div className="text-[32px] font-semibold tracking-[-0.06em] text-[#FAF9F6] md:text-[40px]">
                  {isCouponApplied ? '0원' : selectedPlan.price}
                </div>
              </div>
            </div>
          </div>
          {isCouponApplied ? (
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <button
                type="button"
                onClick={handleCancelCoupon}
                disabled={isCheckoutSubmitting}
                className="h-12 rounded-[16px] border border-[#3A3D43] bg-transparent text-sm font-semibold text-[#D1D5DB] transition hover:bg-[#1B1E24] disabled:cursor-not-allowed disabled:opacity-70"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => {
                  void handleCheckout()
                }}
                disabled={isCheckoutSubmitting}
                className="h-12 rounded-[16px] bg-[#FAF9F6] text-sm font-bold text-[#0F1117] transition hover:bg-[#E5E7EB] disabled:cursor-not-allowed disabled:opacity-70"
              >
                {isCheckoutSubmitting ? '처리 중' : '혜택 적용하고 시작하기'}
              </button>
            </div>
          ) : null}
          {error ? (
            <div className="mt-3 rounded-2xl border border-[#7F1D1D] bg-[#2A1417] px-4 py-3 text-sm leading-6 text-[#FCA5A5]">
              {error}
            </div>
          ) : null}
          {success ? (
            <div className="mt-3 rounded-2xl border border-[#315C3A] bg-[#122418] px-4 py-3 text-sm leading-6 text-[#86EFAC]">
              {success}
            </div>
          ) : null}
          {entitlementStatus?.entitlement?.endsAt ? (
            <p className="mt-3 text-xs text-[#868584]">
              현재 플랜 만료일: {formatDate(entitlementStatus.entitlement.endsAt)}
            </p>
          ) : null}
        </section>

        <div className="mx-auto mt-6 flex max-w-[760px] flex-col gap-3 sm:flex-row">
          <a
            href="/"
            className="inline-flex h-12 flex-1 items-center justify-center rounded-[16px] border border-[#3A3D43] bg-transparent text-sm font-semibold text-[#D1D5DB] transition hover:bg-[#1B1E24] hover:text-[#FAF9F6]"
          >
            홈으로 가기
          </a>
          <a
            href="/studio"
            className="btn-solid-contrast inline-flex h-12 flex-1 items-center justify-center rounded-[16px] text-sm font-bold transition hover:bg-white"
          >
            레퍼런스 분석 시작하기
          </a>
        </div>
      </div>
    </main>
  )
}

const TOOL_VOICE_TONE_LABELS = {
  expert: '전문가형',
  friendly: '친근한 언니형',
  coach: '코치형',
  storyteller: '스토리텔러형',
  trendy: '트렌디한 MZ 톤',
}

const CAPTION_MONETIZATION_MODELS = [
  {
    id: 'affiliate',
    label: '쿠팡파트너스/제휴',
    description: '쿠팡파트너스 : 쿠팡파트너스는 팔로워 수보다 클릭 가능한 콘텐츠 수, 검색 유입, 저장형 정보, 제품 신뢰도가 더 중요합니다. 쿠팡파트너스는 공개 자료마다 수수료율 설명이 다르기 때문에, 실제 운영 시에는 반드시 쿠팡파트너스 대시보드의 최신 카테고리별 수수료를 확인해야 합니다. 현실적으로 제휴 수익은 아래 공식으로 계산하면 됩니다.',
    categoryLine: '쿠팡파트너스/제휴 마케팅에 잘 맞는 카테고리 : 살림, 육아, 반려동물, 운동, 패션, 테크가젯, 요리, 여행 준비물입니다. 이유는 "제품 추천 -> 즉시 구매"가 자연스럽기 때문입니다.',
  },
  {
    id: 'group_buy',
    label: '공동구매',
    description: '공동구매 : 공동구매는 단순 광고보다 판매에 가까운 구조입니다. 브랜드가 상품을 주고, 인플루언서는 팔로워에게 기간 한정 혜택으로 판매합니다. 수익은 보통 판매수수료, 마진, 정산 계약, 성과 보너스 형태로 납니다.',
    categoryLine: '공동구매에 잘 맞는 카테고리 : 뷰티, 식품, 건강, 육아, 살림, 반려동물, 패션, 요리, 멘탈케어, 교육 키트입니다. 특히 "반복 구매"가 가능한 제품이 좋습니다.',
  },
  {
    id: 'bonus',
    label: '게시물 보너스/플랫폼 보상',
    description: '게시물 보너스 / 플랫폼 보상 : 이건 제일 조심해야 합니다. Instagram Reels Play 같은 보너스 프로그램은 더 이상 활성화되어 있지 않고, 플랫폼 보상은 초대형/변동형으로 바뀌는 흐름입니다. 메인 수익보다 조회수 콘텐츠를 광고, 공구, 제휴, 대행으로 연결하는 보조 수단으로 보는 게 맞습니다.',
    categoryLine: '게시물 보너스에 잘 맞는 카테고리 : 자기계발, AI, 재테크, 교육, 멘탈케어, 살림 꿀팁, 육아 체크리스트, 운동 루틴입니다. 이유는 저장과 공유가 잘 일어나기 때문입니다.',
  },
  {
    id: 'sponsor',
    label: '광고/PPL/협찬',
    description: '광고 / PPL / 협찬 : 광고/PPL은 팔로워 수만 보는 게 아니라 계정 결, 참여율, 콘텐츠 퀄리티, 타깃 정확도를 봅니다. 구매력 있는 타깃이 명확하면 소형 계정도 단가를 받을 수 있습니다.',
    categoryLine: '광고 / PPL / 협찬에 잘 맞는 카테고리 : 뷰티, 패션, 운동, 육아, 반려동물, 여행, 테크가젯, 전문직 홍보, 교육, AI SaaS입니다.',
  },
  {
    id: 'agency',
    label: '대행',
    description: '대행 : 대행은 숨은 고수익 모델입니다. 팔로워가 없어도 가능합니다. "내 계정으로 돈 버는 것"이 아니라 "남의 계정을 키워주고 돈 받는 것"이기 때문입니다.',
    categoryLine: '대행에 잘 맞는 카테고리 : AI, 전문직, 병원, 학원, 운동센터, 쇼핑몰, 여행업, 교육업 쪽이 특히 좋습니다.',
  },
]

const CAPTION_GENERATION_PROGRESS_STEPS = [
  {
    title: '레퍼런스 캡션 구조를 읽는 중입니다',
    description: 'A/B 캡션의 훅 방식, 문장 길이, 줄바꿈, 이모지 사용을 먼저 확인하고 있습니다.',
  },
  {
    title: '계정 세팅과 영상 주제를 맞추는 중입니다',
    description: '현재 계정 카테고리, 말투, 수익화 방향에 맞게 바꿀 기준을 잡고 있습니다.',
  },
  {
    title: '레퍼런스 흐름을 유지해서 초안을 쓰는 중입니다',
    description: '원문을 베끼지 않으면서 문장 호흡과 CTA 위치가 비슷하게 나오도록 생성하고 있습니다.',
  },
  {
    title: 'A/B 길이와 이모지 결을 맞추는 중입니다',
    description: '캡션이 너무 짧거나 딱딱해지지 않게 길이와 표현 밀도를 점검하고 있습니다.',
  },
  {
    title: '마지막으로 자연스럽게 다듬는 중입니다',
    description: '해시태그, 금지 표현, 계정 톤을 확인한 뒤 결과를 준비하고 있습니다.',
  },
]

function ToolPage({ type }) {
  const isCaption = type === 'caption'
  const { currentAccount, currentProjectId, toolHistory, isCurrentAccountConfigured } = useAppState()
  const initialHistory = useRef(toolHistory.items.find(item => item.id === toolHistory.selected && item.kind === type)).current
  const [savedRecord, setSavedRecord] = useState(initialHistory || null)
  const [pendingHistory, setPendingHistory] = useState(null)
  const [isSavingHistory, setIsSavingHistory] = useState(false)
  const mounted = useRef(true)
  const thumbnailRequest = useRef(0)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const [captionA, setCaptionA] = useState('')
  const [captionB, setCaptionB] = useState('')
  const [captionTopic, setCaptionTopic] = useState('')
  const [thumbnailTopic, setThumbnailTopic] = useState('')
  const [accountProfile, setAccountProfile] = useState(null)
  const [monetizationModel, setMonetizationModel] = useState(CAPTION_MONETIZATION_MODELS[0].id)
  const [captionResult, setCaptionResult] = useState(null)
  const [editableCaptionDraft, setEditableCaptionDraft] = useState('')
  const [captionCategoryRule, setCaptionCategoryRule] = useState(null)
  const [thumbnailFile, setThumbnailFile] = useState(null)
  const [thumbnailPreviewUrl, setThumbnailPreviewUrl] = useState('')
  const [thumbnailAnalysis, setThumbnailAnalysis] = useState(null)
  const [thumbnailTitleResult, setThumbnailTitleResult] = useState(null)
  const [isThumbnailAnalyzing, setIsThumbnailAnalyzing] = useState(false)
  const [toolError, setToolError] = useState('')
  const [toolNotice, setToolNotice] = useState('')
  const [isGenerating, setIsGenerating] = useState(false)
  const [generationProgressIndex, setGenerationProgressIndex] = useState(0)
  const [isCaptionPdfExporting, setIsCaptionPdfExporting] = useState(false)
  const [isCaptionCopied, setIsCaptionCopied] = useState(false)
  const [copiedThumbnailTitleKey, setCopiedThumbnailTitleKey] = useState('')
  const copiedCaptionTimerRef = useRef(null)
  const copiedThumbnailTitleTimerRef = useRef(null)
  const accountSettings = accountProfile?.settings && typeof accountProfile.settings === 'object'
    ? accountProfile.settings
    : {}
  const accountCategory = accountSettings.category || accountProfile?.category || '설정 없음'
  const accountVoiceToneIds = Array.isArray(accountSettings.voiceTones)
    ? accountSettings.voiceTones
    : [accountSettings.voiceTone || accountProfile?.tone].filter(Boolean)
  const accountVoiceTone = accountVoiceToneIds.length
    ? accountVoiceToneIds.map((item) => TOOL_VOICE_TONE_LABELS[item] || item).join(' + ')
    : '설정 없음'
  const selectedMonetization = CAPTION_MONETIZATION_MODELS.find((item) => item.id === monetizationModel) || CAPTION_MONETIZATION_MODELS[0]
  const captionStrategyRule = getCaptionStrategyRule(accountCategory, monetizationModel)
  const displayedHashtags = Array.isArray(captionResult?.hashtags)
    ? captionResult.hashtags
        .map((item) => String(item || '').trim().replace(/^#+/, '').replace(/\s+/g, ''))
        .filter(Boolean)
        .map((item) => `#${item}`)
    : []
  const title = isCaption ? '캡션 생성기' : '썸네일 제목 생성기'
  const description = isCaption
    ? '캡션 2개를 참고해 계정 톤과 구조에 맞는 새 캡션 초안을 만듭니다.'
    : '썸네일 이미지와 영상 주제를 바탕으로 제목 카피 후보를 만듭니다.'
  const generationProgress =
    CAPTION_GENERATION_PROGRESS_STEPS[generationProgressIndex] || CAPTION_GENERATION_PROGRESS_STEPS[0]

  useEffect(() => {
    let ignore = false
    if (!currentAccount?.id) {
      setAccountProfile(null)
      return undefined
    }

    loadAccountProfile({ accountId: currentAccount.id })
      .then((payload) => {
        if (!ignore) {
          setAccountProfile(payload?.profile || null)
        }
      })
      .catch(() => {
        if (!ignore) {
          setAccountProfile(null)
        }
      })

    return () => {
      ignore = true
    }
  }, [currentAccount?.id])

  useEffect(() => {
    setToolError('')
    setToolNotice('')
    setIsGenerating(false)
    setGenerationProgressIndex(0)
    setCaptionResult(null)
    setEditableCaptionDraft('')
    setThumbnailFile(null)
    setThumbnailAnalysis(null)
    setThumbnailTitleResult(null)
    setIsThumbnailAnalyzing(false)
    setCopiedThumbnailTitleKey('')
    setIsCaptionCopied(false)
    setIsCaptionPdfExporting(false)
  }, [type])

  useEffect(() => {
    setToolError('')
    setToolNotice('')
    setIsGenerating(false)
    setGenerationProgressIndex(0)
    setCaptionResult(null)
    setEditableCaptionDraft('')
    setCaptionTopic('')
    setThumbnailTopic('')
    setCaptionA('')
    setCaptionB('')
    setThumbnailFile(null)
    setThumbnailAnalysis(null)
    setThumbnailTitleResult(null)
    setIsThumbnailAnalyzing(false)
    setCopiedThumbnailTitleKey('')
    setIsCaptionCopied(false)
    setIsCaptionPdfExporting(false)
  }, [currentAccount?.id])

  useEffect(() => {
    if (!initialHistory) return
    const input = initialHistory.input
    if (isCaption) {
      setCaptionTopic(input.topic)
      setCaptionA(input.captionA || '')
      setCaptionB(input.captionB || '')
      setMonetizationModel(input.monetizationModel || CAPTION_MONETIZATION_MODELS[0].id)
      setCaptionResult(initialHistory.result)
      setEditableCaptionDraft(initialHistory.edited_caption ?? initialHistory.result.caption ?? '')
    } else {
      setThumbnailTopic(input.topic)
      setThumbnailAnalysis(input.imageAnalysis || null)
      setThumbnailTitleResult(initialHistory.result)
    }
  }, [initialHistory, isCaption])

  useEffect(() => {
    return () => {
      if (copiedCaptionTimerRef.current) {
        window.clearTimeout(copiedCaptionTimerRef.current)
      }
      if (copiedThumbnailTitleTimerRef.current) {
        window.clearTimeout(copiedThumbnailTitleTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!isCaption || !isGenerating) {
      setGenerationProgressIndex(0)
      return undefined
    }

    const startedAt = Date.now()
    const updateProgress = () => {
      const elapsed = Date.now() - startedAt
      const nextIndex = Math.min(
        CAPTION_GENERATION_PROGRESS_STEPS.length - 1,
        Math.floor(elapsed / 7000),
      )
      setGenerationProgressIndex(nextIndex)
    }

    updateProgress()
    const timer = window.setInterval(updateProgress, 1500)

    return () => {
      window.clearInterval(timer)
    }
  }, [isCaption, isGenerating])

  useEffect(() => {
    if (!thumbnailFile) {
      setThumbnailPreviewUrl(initialHistory?.input?.imagePreview || '')
      return undefined
    }

    const nextUrl = URL.createObjectURL(thumbnailFile)
    setThumbnailPreviewUrl(nextUrl)

    return () => {
      URL.revokeObjectURL(nextUrl)
    }
  }, [thumbnailFile, initialHistory])

  useEffect(() => {
    let ignore = false
    if (!isCaption || !accountCategory || accountCategory === '설정 없음') {
      setCaptionCategoryRule(null)
      return undefined
    }

    loadCaptionCategoryRule({ category: accountCategory })
      .then((payload) => {
        if (!ignore) {
          setCaptionCategoryRule(payload?.rule || null)
        }
      })
      .catch(() => {
        if (!ignore) {
          setCaptionCategoryRule(null)
        }
      })

    return () => {
      ignore = true
    }
  }, [isCaption, accountCategory])

  const saveGeneratedHistory = async (snapshot) => {
    if (mounted.current) { setPendingHistory(snapshot); setIsSavingHistory(true) }
    try {
      const item = await toolHistory.save(snapshot)
      if (mounted.current) {
        setSavedRecord(item)
        setPendingHistory(null)
        setToolError('')
        setToolNotice('최근 내역에 저장했습니다.')
      }
    } catch (error) {
      if (mounted.current) setToolError(`결과는 생성되었지만 내역 저장에 실패했습니다. ${error.message || ''}`)
    } finally {
      if (mounted.current) setIsSavingHistory(false)
    }
  }

  const saveEditedCaption = async () => {
    if (!savedRecord || isSavingHistory) return
    setIsSavingHistory(true)
    setToolError('')
    try {
      const item = await toolHistory.update(savedRecord.id, { editedCaption: editableCaptionDraft, version: savedRecord.version })
      if (mounted.current) { setSavedRecord(item); setToolNotice('수정한 캡션을 저장했습니다.') }
    } catch (error) {
      if (mounted.current) setToolError(error.message || '수정 내용을 저장하지 못했습니다.')
    } finally {
      if (mounted.current) setIsSavingHistory(false)
    }
  }

  const handleGenerateCaption = async () => {
    if (isGenerating || isSavingHistory || pendingHistory) return
    setToolError('')
    setToolNotice('')
    setCaptionResult(null)
    setEditableCaptionDraft('')

    if (!captionTopic.trim()) {
      setToolError('내 영상 주제를 입력해주세요.')
      return
    }

    if (!captionA.trim() || !captionB.trim()) {
      setToolError('레퍼런스 캡션 A와 B를 모두 입력해주세요.')
      return
    }

    setIsGenerating(true)
    setGenerationProgressIndex(0)
    try {
      const result = await generateCaptionDraft({
        accountId: currentAccount.id,
        topic: captionTopic,
        captionA,
        captionB,
        monetizationModel: selectedMonetization.label,
        category: accountCategory,
        strategyText: captionStrategyRule.strategyText,
        hookDirection: captionStrategyRule.hookDirection,
        bodyFocus: captionStrategyRule.bodyFocus,
        ctaExamples: captionStrategyRule.ctaExamples,
        riskNotes: captionStrategyRule.riskNotes,
        bannedExpressions: captionStrategyRule.bannedExpressions,
      })
      if (mounted.current) {
        setCaptionResult(result)
        setEditableCaptionDraft(result.caption || '')
        setSavedRecord(null)
      }
      await saveGeneratedHistory({ id: crypto.randomUUID(), kind: 'caption', projectId: currentProjectId || null,
        input: { topic: captionTopic, captionA, captionB, monetizationModel }, result })
    } catch (error) {
      if (mounted.current) setToolError(error.message || '캡션 생성에 실패했습니다.')
    } finally {
      if (mounted.current) setIsGenerating(false)
    }
  }

  const handleThumbnailFile = async (file) => {
    if (isGenerating || isSavingHistory || pendingHistory) return
    setToolError('')
    setToolNotice('')
    if (!file) {
      return
    }
    if (!file.type?.startsWith('image/')) {
      setToolError('썸네일 이미지만 업로드할 수 있습니다.')
      return
    }
    const request = ++thumbnailRequest.current
    setThumbnailFile(file)
    setThumbnailAnalysis(null)
    setThumbnailTitleResult(null)
    setIsThumbnailAnalyzing(true)
    try {
      const payload = await analyzeThumbnailImage({
        image: file,
        accountId: currentAccount.id,
        topic: thumbnailTopic,
      })
      if (mounted.current && request === thumbnailRequest.current) setThumbnailAnalysis(payload?.analysis || null)
    } catch (error) {
      if (mounted.current && request === thumbnailRequest.current) setToolError(error.message || '썸네일 이미지 분석에 실패했습니다.')
    } finally {
      if (mounted.current && request === thumbnailRequest.current) setIsThumbnailAnalyzing(false)
    }
  }

  const handleGenerateThumbnailTitles = async () => {
    if (isGenerating || isSavingHistory || pendingHistory) return
    setToolError('')
    setToolNotice('')
    setThumbnailTitleResult(null)

    if (!thumbnailFile && !initialHistory?.input?.imageAnalysis) {
      setToolError('썸네일 이미지를 먼저 업로드해주세요.')
      return
    }

    if (!thumbnailTopic.trim()) {
      setToolError('영상 주제를 입력해주세요.')
      return
    }

    if (!thumbnailAnalysis) {
      setToolError('이미지 분석이 끝난 뒤 다시 시도해주세요.')
      return
    }

    setIsGenerating(true)
    try {
      const imagePreview = thumbnailFile ? await historyThumbnail(thumbnailFile) : initialHistory?.input?.imagePreview || null
      const result = await generateThumbnailTitles({
        topic: thumbnailTopic,
        accountId: currentAccount.id,
        imageAnalysis: thumbnailAnalysis,
      })
      if (mounted.current) { setThumbnailTitleResult(result); setSavedRecord(null) }
      await saveGeneratedHistory({ id: crypto.randomUUID(), kind: 'thumbnail', projectId: currentProjectId || null,
        input: { topic: thumbnailTopic, imageAnalysis: thumbnailAnalysis, imagePreview, fileName: thumbnailFile?.name || initialHistory?.input?.fileName || '' }, result })
    } catch (error) {
      if (mounted.current) setToolError(error.message || '썸네일 제목 생성에 실패했습니다.')
    } finally {
      if (mounted.current) setIsGenerating(false)
    }
  }

  const writeClipboardText = async (text) => {
    const normalizedText = String(text || '').trim()
    if (!normalizedText) {
      return false
    }

    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(normalizedText)
      return true
    }

    const textarea = document.createElement('textarea')
    textarea.value = normalizedText
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.left = '-9999px'
    document.body.appendChild(textarea)
    textarea.select()
    document.execCommand('copy')
    document.body.removeChild(textarea)
    return true
  }

  const copyCaptionDraft = async () => {
    try {
      const copied = await writeClipboardText(editableCaptionDraft)
      if (!copied) {
        return
      }

      setIsCaptionCopied(true)
      if (copiedCaptionTimerRef.current) {
        window.clearTimeout(copiedCaptionTimerRef.current)
      }
      copiedCaptionTimerRef.current = window.setTimeout(() => {
        setIsCaptionCopied(false)
        copiedCaptionTimerRef.current = null
      }, 1400)
    } catch {
      setToolError('캡션 복사에 실패했습니다.')
    }
  }

  const exportCaptionPdf = async () => {
    if (isCaptionPdfExporting) {
      return
    }

    const normalizedCaption = editableCaptionDraft.trim()
    if (!normalizedCaption) {
      return
    }

    setToolError('')
    setToolNotice('')
    setIsCaptionPdfExporting(true)
    try {
      const result = await downloadScriptPdf({
        title: `${captionTopic.trim() || '캡션'} · 캡션 생성결과`,
        sections: [
          { label: '내 영상 주제', value: captionTopic.trim() || '입력된 영상 주제 없음' },
          { label: '캡션 내용', value: normalizedCaption },
          { label: '해시태그', value: displayedHashtags.length ? displayedHashtags.join(' ') : '해시태그 없음' },
        ],
      })
      setToolNotice(
        result?.delivery === 'new-tab'
          ? 'PDF가 새 탭으로 열렸습니다. 저장이 필요하면 브라우저 공유/저장을 사용해주세요.'
          : 'PDF 다운로드를 시작했습니다.',
      )
    } catch (error) {
      const reason = error?.message || 'PDF 내보내기에 실패했습니다.'
      setToolNotice('')
      setToolError(`${reason} PDF가 계속 실패하면 결과 상단의 복사 버튼으로 텍스트를 먼저 보관해주세요.`)
    } finally {
      setIsCaptionPdfExporting(false)
    }
  }

  const resetCaptionDraftInputs = () => {
    setSavedRecord(null)
    setPendingHistory(null)
    setCaptionA('')
    setCaptionB('')
    setCaptionResult(null)
    setEditableCaptionDraft('')
    setToolError('')
    setToolNotice('')
    setIsCaptionCopied(false)
  }

  const copyThumbnailTitle = async (titleText, copyKey) => {
    const normalizedTitle = String(titleText || '').trim()
    if (!normalizedTitle) {
      return
    }

    try {
      await writeClipboardText(normalizedTitle)

      setCopiedThumbnailTitleKey(copyKey)
      if (copiedThumbnailTitleTimerRef.current) {
        window.clearTimeout(copiedThumbnailTitleTimerRef.current)
      }
      copiedThumbnailTitleTimerRef.current = window.setTimeout(() => {
        setCopiedThumbnailTitleKey('')
        copiedThumbnailTitleTimerRef.current = null
      }, 1400)
    } catch {
      setToolError('제목 복사에 실패했습니다.')
    }
  }

  return (
    <div className="h-full overflow-y-auto bg-[#0D0F14] px-6 py-8 text-[#F3F4F6] md:px-10">
      <div className="mx-auto max-w-[920px]">
        <div className="inline-flex rounded-full border border-[#374151] bg-[#12151D] px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#E5E7EB]">
          Content Tool
        </div>
        <h1 className="mt-5 text-[34px] font-bold tracking-[-0.04em] text-[#F3F4F6]">
          {title}
        </h1>
        <p className="mt-3 max-w-[680px] text-sm leading-7 text-[#AEB6C5]">{description}</p>

        <section className="mt-8 rounded-[28px] border border-[#2F3543] bg-[#121821] p-5 shadow-[0_18px_48px_rgba(0,0,0,0.24)]">
          {isCaption ? (
            <div className="grid gap-5">
              <div className="grid gap-3 rounded-[20px] border border-[#2F3543] bg-[#0F131B] px-4 py-4 md:grid-cols-3">
                <div>
                  <div className="text-sm font-semibold tracking-[0.03em] text-[#AEB6C5]">계정</div>
                  <div className="mt-1 text-sm font-semibold text-[#E5E7EB]">{currentAccount?.name || '선택된 계정'}</div>
                </div>
                <div>
                  <div className="text-sm font-semibold tracking-[0.03em] text-[#AEB6C5]">카테고리</div>
                  <div className="mt-1 text-sm font-semibold text-[#E5E7EB]">{accountCategory}</div>
                </div>
                <div>
                  <div className="text-sm font-semibold tracking-[0.03em] text-[#AEB6C5]">톤</div>
                  <div className="mt-1 text-sm font-semibold text-[#E5E7EB]">{accountVoiceTone}</div>
                </div>
                {!isCurrentAccountConfigured ? (
                  <div className="md:col-span-3 text-xs leading-5 text-[#FBBF24]">
                    계정 설정이 비어 있으면 기본 톤으로 생성됩니다.
                  </div>
                ) : null}
              </div>

              <div className="grid gap-2">
                <span className="text-sm font-semibold text-[#E5E7EB]">수익화 모델 선택</span>
                <div className="grid gap-2 md:grid-cols-5">
                  {CAPTION_MONETIZATION_MODELS.map((item) => {
                    const active = item.id === monetizationModel
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setMonetizationModel(item.id)}
                        className={`min-h-[48px] rounded-[16px] border px-3 text-sm font-semibold transition ${
                          active
                            ? 'border-[#F3F4F6] bg-[#FAF9F6] text-[#111827]'
                            : 'border-[#2F3543] bg-[#0F131B] text-[#AEB6C5] hover:bg-[#171D27] hover:text-[#E5E7EB]'
                        }`}
                      >
                        {item.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="rounded-[20px] border border-[#2F3543] bg-[#0F131B] p-4">
                <div className="text-base font-semibold tracking-[0.01em] text-[#D1D5DB]">시장 배경</div>
                <div className="mt-2 grid gap-2 text-sm leading-6 text-[#D1D5DB]">
                  <p>
                    국내는 온라인 광고, 크리에이터 미디어, 라이브/숏폼 커머스가 같이 커지는 구조입니다. 2024년 국내 온라인 광고비는 10조 1,011억 원으로 전년 대비 7.9% 증가했고, 2023년 국내 디지털 크리에이터 미디어 산업은 매출 5조 3,159억 원 규모로 조사됐습니다.
                  </p>
                  <p>
                    공동구매와 연결되는 라이브커머스/숏폼커머스도 성장 중입니다. 2024년 국내 라이브커머스 시장은 약 4.4조 원, 전년 대비 47% 성장한 것으로 추정되며 유튜브, 네이버, 쿠팡도 쇼핑 기능을 계속 강화하고 있습니다.
                  </p>
                </div>
              </div>

              <div className="grid gap-3 rounded-[20px] border border-[#2F3543] bg-[#0F131B] p-4">
                <p className="text-sm leading-7 text-[#E5E7EB]">{selectedMonetization.description}</p>
                <p className="text-sm leading-7 text-[#E5E7EB]">{selectedMonetization.categoryLine}</p>
              </div>

              <div className="grid gap-3 rounded-[20px] border border-[#2F3543] bg-[#0F131B] p-4">
                <div>
                  <div className="text-base font-semibold tracking-[0.01em] text-[#D1D5DB]">
                    {accountCategory} × {selectedMonetization.label} 캡션 전략
                  </div>
                  <p className="mt-1 text-sm leading-7 text-[#E5E7EB]">{captionStrategyRule.strategyText}</p>
                </div>
                {captionCategoryRule ? (
                  <div className="rounded-2xl border border-[#2F3543] bg-[#121821] px-4 py-3">
                    <div className="text-sm font-semibold tracking-[0.03em] text-[#AEB6C5]">
                      현재 계정 카테고리 전략: {captionCategoryRule.category}
                    </div>
                    <p className="mt-1 text-sm leading-6 text-[#E5E7EB]">핵심: {captionCategoryRule.core}</p>
                    {Array.isArray(captionCategoryRule.winningFeatures) && captionCategoryRule.winningFeatures.length ? (
                      <p className="mt-1 text-xs leading-5 text-[#AEB6C5]">
                        잘 터지는 특징: {captionCategoryRule.winningFeatures.slice(0, 3).join(', ')}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                <div className="grid gap-3 md:grid-cols-2">
                  <div>
                    <div className="text-sm font-semibold tracking-[0.03em] text-[#AEB6C5]">Hook 방향</div>
                    <p className="mt-1 text-sm leading-6 text-[#E5E7EB]">{captionStrategyRule.hookDirection.join(', ')}</p>
                  </div>
                  <div>
                    <div className="text-sm font-semibold tracking-[0.03em] text-[#AEB6C5]">본문 강조점</div>
                    <p className="mt-1 text-sm leading-6 text-[#E5E7EB]">{captionStrategyRule.bodyFocus.join(', ')}</p>
                  </div>
                  <div>
                    <div className="text-sm font-semibold tracking-[0.03em] text-[#AEB6C5]">CTA 예시</div>
                    <p className="mt-1 text-sm leading-6 text-[#E5E7EB]">{captionStrategyRule.ctaExamples.join(', ')}</p>
                  </div>
                  <div>
                    <div className="text-sm font-semibold tracking-[0.03em] text-[#AEB6C5]">피해야 할 표현</div>
                    <p className="mt-1 text-sm leading-6 text-[#E5E7EB]">{captionStrategyRule.bannedExpressions.join(', ')}</p>
                  </div>
                </div>
              </div>

              <div className="mt-3 border-t border-[#2F3543] pt-6">
                <div className="grid gap-5 rounded-[24px] border border-[#485064] bg-[#0B1018] p-5 shadow-[0_16px_36px_rgba(0,0,0,0.18)]">
                <label className="grid gap-2">
                  <span className="text-sm font-semibold text-[#E5E7EB]">내 영상 주제</span>
                  <input
                    value={captionTopic}
                    onChange={(event) => {
                      setCaptionTopic(event.target.value)
                      setToolError('')
                      setToolNotice('')
                    }}
                    className="h-12 rounded-[16px] border border-[#2F3543] bg-[#0F131B] px-4 text-sm text-[#E5E7EB] outline-none placeholder:text-[#6B7280]"
                    disabled={isGenerating || isSavingHistory}
                  placeholder="예: 헬스 초보 루틴 PDF 소개"
                  />
                </label>
                <label className="grid gap-2">
                  <span className="text-sm font-semibold text-[#E5E7EB]">레퍼런스 캡션 A 입력</span>
                  <textarea
                    value={captionA}
                    onChange={(event) => {
                      setCaptionA(event.target.value)
                      setToolError('')
                      setToolNotice('')
                    }}
                    rows={7}
                    className="resize-y rounded-[18px] border border-[#343B49] bg-[#0F131B] px-4 py-3 text-sm leading-7 text-[#E5E7EB] outline-none placeholder:text-[#6B7280]"
                    placeholder="첫 번째 캡션을 붙여넣으세요."
                  />
                </label>
                <label className="grid gap-2">
                  <span className="text-sm font-semibold text-[#E5E7EB]">레퍼런스 캡션 B 입력</span>
                  <textarea
                    value={captionB}
                    onChange={(event) => {
                      setCaptionB(event.target.value)
                      setToolError('')
                      setToolNotice('')
                    }}
                    rows={7}
                    className="resize-y rounded-[18px] border border-[#343B49] bg-[#0F131B] px-4 py-3 text-sm leading-7 text-[#E5E7EB] outline-none placeholder:text-[#6B7280]"
                    placeholder="두 번째 캡션을 붙여넣으세요."
                  />
                </label>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid gap-4">
              <label className="grid gap-2">
                <span className="text-sm font-semibold text-[#E5E7EB]">레퍼런스 썸네일 이미지</span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(event) => {
                    handleThumbnailFile(event.target.files?.[0])
                    event.target.value = ''
                  }}
                />
                <div
                  className="group flex min-h-[220px] cursor-pointer items-center justify-center overflow-hidden rounded-[22px] border border-dashed border-[#3A414F] bg-[#0F131B] px-4 text-center text-sm text-[#8E97A6] transition hover:border-[#6B7280] hover:bg-[#111722]"
                  onDragOver={(event) => {
                    event.preventDefault()
                  }}
                  onDrop={(event) => {
                    event.preventDefault()
                    handleThumbnailFile(event.dataTransfer.files?.[0])
                  }}
                >
                  {thumbnailPreviewUrl ? (
                    <div className="grid w-full gap-3">
                      <img
                        src={thumbnailPreviewUrl}
                        alt="업로드한 썸네일 미리보기"
                        className="max-h-[360px] w-full rounded-[18px] object-contain"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#AEB6C5]">
                        <span className="truncate">{thumbnailFile?.name || initialHistory?.input?.fileName}</span>
                        <span>{isThumbnailAnalyzing ? '이미지를 분석 중입니다...' : '이미지를 다시 누르거나 드래그해서 교체'}</span>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="text-sm font-semibold text-[#E5E7EB]">썸네일 이미지 업로드</div>
                      <div className="mt-2 text-sm leading-6 text-[#8E97A6]">
                        클릭해서 이미지를 선택하거나 이 영역에 드래그하세요.
                      </div>
                    </div>
                  )}
                </div>
              </label>
              {isThumbnailAnalyzing ? (
                <div className="rounded-[20px] border border-[#2F3543] bg-[#0F131B] px-4 py-4 text-sm leading-6 text-[#AEB6C5]">
                  썸네일 이미지 안의 텍스트, 분위기, 구도, 제목을 얹기 좋은 위치를 분석하고 있습니다.
                </div>
              ) : null}
              {thumbnailAnalysis ? (
                <div className="grid gap-3 rounded-[20px] border border-[#2F3543] bg-[#0F131B] p-4">
                  <div className="text-base font-semibold tracking-[0.01em] text-[#D1D5DB]">이미지 분석 결과</div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div>
                      <div className="text-sm font-semibold tracking-[0.03em] text-[#AEB6C5]">감지된 텍스트</div>
                      <p className="mt-1 text-sm leading-6 text-[#E5E7EB]">
                        {thumbnailAnalysis.detectedText?.length ? thumbnailAnalysis.detectedText.join(', ') : '없음'}
                      </p>
                    </div>
                    <div>
                      <div className="text-sm font-semibold tracking-[0.03em] text-[#AEB6C5]">주요 요소</div>
                      <p className="mt-1 text-sm leading-6 text-[#E5E7EB]">
                        {thumbnailAnalysis.mainObjects?.length ? thumbnailAnalysis.mainObjects.join(', ') : '없음'}
                      </p>
                    </div>
                    <div>
                      <div className="text-sm font-semibold tracking-[0.03em] text-[#AEB6C5]">분위기</div>
                      <p className="mt-1 text-sm leading-6 text-[#E5E7EB]">{thumbnailAnalysis.visualMood || '-'}</p>
                    </div>
                    <div>
                      <div className="text-sm font-semibold tracking-[0.03em] text-[#AEB6C5]">제목 위치</div>
                      <p className="mt-1 text-sm leading-6 text-[#E5E7EB]">{thumbnailAnalysis.titleSpace || '-'}</p>
                    </div>
                  </div>
                  {thumbnailAnalysis.titleDirections?.length ? (
                    <div>
                      <div className="text-sm font-semibold tracking-[0.03em] text-[#AEB6C5]">레퍼런스 제목 결</div>
                      <p className="mt-1 text-sm leading-6 text-[#E5E7EB]">{thumbnailAnalysis.titleDirections.join(', ')}</p>
                    </div>
                  ) : null}
                  {thumbnailAnalysis.titleBlueprint?.keepStructure?.length ? (
                    <div>
                      <div className="text-sm font-semibold tracking-[0.03em] text-[#AEB6C5]">레퍼런스 제목 틀</div>
                      <p className="mt-1 text-sm leading-6 text-[#E5E7EB]">
                        {thumbnailAnalysis.titleBlueprint.keepStructure.join(', ')}
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : null}
              <label className="grid gap-2">
                <span className="text-sm font-semibold text-[#E5E7EB]">영상 주제</span>
                <input
                  value={thumbnailTopic}
                  onChange={(event) => {
                    setThumbnailTopic(event.target.value)
                    setToolError('')
                    setToolNotice('')
                    setThumbnailTitleResult(null)
                  }}
                  className="h-12 rounded-[16px] border border-[#2F3543] bg-[#0F131B] px-4 text-sm text-[#E5E7EB] outline-none placeholder:text-[#6B7280]"
                  disabled={isGenerating || isSavingHistory}
                  placeholder="예: 운동해도 몸이 안 바뀌는 이유"
                />
              </label>
            </div>
          )}

          {toolError ? (
            <div className="mt-5 rounded-2xl border border-[#7F1D1D] bg-[#2A1417] px-4 py-3 text-sm leading-6 text-[#FCA5A5]">
              {toolError}
            </div>
          ) : null}

          {pendingHistory ? (
            <button type="button" disabled={isSavingHistory} onClick={() => saveGeneratedHistory(pendingHistory)}
              className="mt-3 rounded-xl border border-[#485064] px-4 py-2 text-sm text-white disabled:opacity-50">
              {isSavingHistory ? '내역 저장 중…' : '생성 결과 다시 저장'}
            </button>
          ) : null}

          {toolNotice ? (
            <div className="mt-5 rounded-2xl border border-[#2F6B4F] bg-[#10251D] px-4 py-3 text-sm leading-6 text-[#A7F3D0]">
              {toolNotice}
            </div>
          ) : null}

          {isCaption && isGenerating ? (
            <div className="mt-5 rounded-[22px] border border-[#2F5F8F] bg-[#101A27] px-4 py-4 text-sm leading-6 text-[#D8E9FF] shadow-[0_16px_38px_rgba(0,0,0,0.22)]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 font-semibold text-[#E5F2FF]">
                  <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#60A5FA]" />
                  {generationProgress.title}
                </div>
                <div className="text-xs font-semibold text-[#93C5FD]">
                  {generationProgressIndex + 1} / {CAPTION_GENERATION_PROGRESS_STEPS.length}
                </div>
              </div>
              <p className="mt-2 text-sm leading-6 text-[#AFC7E8]">{generationProgress.description}</p>
              <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-[#1C2A3D]">
                <div
                  className="h-full rounded-full bg-[#60A5FA] transition-all duration-700"
                  style={{
                    width: `${((generationProgressIndex + 1) / CAPTION_GENERATION_PROGRESS_STEPS.length) * 100}%`,
                  }}
                />
              </div>
            </div>
          ) : null}

          {isCaption && captionResult ? (
            <div className="mt-8 border-t border-[#2F3543] pt-6">
              <div className="rounded-[24px] border border-[#485064] bg-[#111722] p-5 shadow-[0_18px_42px_rgba(0,0,0,0.22)]">
              <div className="flex flex-wrap items-center gap-2">
                <div className="text-base font-semibold tracking-[0.01em] text-[#D1D5DB]">내 계정에 맞는 캡션 생성결과</div>
                <button
                  type="button"
                  onClick={copyCaptionDraft}
                  disabled={!editableCaptionDraft.trim()}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    isCaptionCopied
                      ? 'border-[#34D399] bg-[#10231B] text-[#A7F3D0]'
                      : 'border-[#3A414F] bg-[#121821] text-[#AEB6C5] hover:border-[#6B7280] hover:text-[#F3F4F6]'
                  }`}
                  aria-label="캡션 복사"
                  title="캡션 복사"
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4">
                    <path d="M7 6.5A2.5 2.5 0 0 1 9.5 4H14a2 2 0 0 1 2 2v7.5A2.5 2.5 0 0 1 13.5 16H9a2 2 0 0 1-2-2V6.5Z" fill="none" stroke="currentColor" strokeWidth="1.5" />
                    <path d="M5 12.5H4.5A2.5 2.5 0 0 1 2 10V4.5A2.5 2.5 0 0 1 4.5 2H10a2.5 2.5 0 0 1 2.5 2.5V5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                  {isCaptionCopied ? '복사됨' : '복사'}
                </button>
              </div>
              {savedRecord ? <button type="button" onClick={saveEditedCaption}
                disabled={isSavingHistory || editableCaptionDraft === savedRecord.edited_caption}
                className="mt-3 rounded-xl border border-[#485064] px-4 py-2 text-sm text-white disabled:opacity-50">
                {isSavingHistory ? '저장 중…' : '수정한 캡션 저장'}
              </button> : null}
              <textarea
                value={editableCaptionDraft}
                onChange={(event) => setEditableCaptionDraft(event.target.value)}
                rows={7}
                className="mt-3 min-h-[180px] w-full resize-y rounded-[18px] border border-[#343B49] bg-[#0F131B] px-4 py-3 text-sm leading-7 text-[#E5E7EB] outline-none"
              />
              {displayedHashtags.length ? (
                <div className="mt-3 rounded-2xl border border-[#2F3543] bg-[#121821] px-4 py-3">
                  <div className="text-sm font-semibold tracking-[0.03em] text-[#AEB6C5]">해시태그</div>
                  <p className="mt-1 text-sm leading-6 text-[#CBD5E1]">{displayedHashtags.join(' ')}</p>
                </div>
              ) : null}
              {captionResult.rationale ? (
                <p className="mt-3 rounded-2xl border border-[#2F3543] bg-[#121821] px-4 py-3 text-xs leading-5 text-[#AEB6C5]">
                  반영 포인트: {captionResult.rationale}
                </p>
              ) : null}
              {captionResult.referenceQuality ? (
                <div className="mt-3 rounded-2xl border border-[#2F3543] bg-[#121821] px-4 py-3 text-xs leading-5 text-[#AEB6C5]">
                  <div className="font-semibold text-[#D1D5DB]">
                    A/B 구조 반영도: {captionResult.referenceQuality.level || 'unknown'} · {captionResult.referenceQuality.score ?? 0}점
                  </div>
                  {Array.isArray(captionResult.referenceQuality.basis) && captionResult.referenceQuality.basis.length ? (
                    <p className="mt-1">
                      {captionResult.referenceQuality.basis.join(' ')}
                    </p>
                  ) : null}
                  {captionResult.referenceStructure?.averageTextLength ? (
                    <p className="mt-1">
                      A/B 평균 길이 약 {captionResult.referenceStructure.averageTextLength}자 기준으로 생성했습니다.
                    </p>
                  ) : null}
                  {Array.isArray(captionResult.warnings) && captionResult.warnings.length ? (
                    <p className="mt-1">{captionResult.warnings[0]}</p>
                  ) : null}
                </div>
              ) : null}
              {captionResult.safetyCheck?.referenceContamination ? (
                <p className="mt-3 rounded-2xl border border-[#7F1D1D] bg-[#2A1417] px-4 py-3 text-xs leading-5 text-[#FCA5A5]">
                  레퍼런스 유사 표현이 감지됐습니다: {captionResult.safetyCheck.suspiciousReferenceTerms.join(', ')}
                </p>
              ) : null}
              </div>
            </div>
          ) : null}

          {!isCaption && thumbnailTitleResult?.recommendations?.length ? (
            <div className="mt-8 border-t border-[#2F3543] pt-6">
              <div className="grid gap-4 rounded-[24px] border border-[#485064] bg-[#111722] p-5 shadow-[0_18px_42px_rgba(0,0,0,0.22)]">
                <div>
                  <div className="text-base font-semibold tracking-[0.01em] text-[#D1D5DB]">내 계정에 맞는 썸네일 제목 추천</div>
                  <p className="mt-1 text-xs leading-5 text-[#8E97A6]">
                    A/B는 레퍼런스 문장 형식을 따라가고, C는 3단 공식으로 재구성했습니다.
                  </p>
                </div>
                <div className="grid gap-3">
                  {thumbnailTitleResult.recommendations.map((item) => {
                    const copyKey = `${item.type}-${item.title}`
                    const copied = copiedThumbnailTitleKey === copyKey
                    return (
                    <article key={copyKey} className="rounded-[20px] border border-[#2F3543] bg-[#0F131B] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="text-sm font-semibold tracking-[0.03em] text-[#AEB6C5]">
                            추천 {item.type} · {item.label}
                          </div>
                          <button
                            type="button"
                            onClick={() => copyThumbnailTitle(item.title, copyKey)}
                            className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold transition ${
                              copied
                                ? 'border-[#34D399] bg-[#10231B] text-[#A7F3D0]'
                                : 'border-[#3A414F] bg-[#121821] text-[#AEB6C5] hover:border-[#6B7280] hover:text-[#F3F4F6]'
                            }`}
                            aria-label={`추천 ${item.type} 제목 복사`}
                            title="제목 복사"
                          >
                            <svg viewBox="0 0 20 20" aria-hidden="true" className="h-4 w-4">
                              <path d="M7 6.5A2.5 2.5 0 0 1 9.5 4H14a2 2 0 0 1 2 2v7.5A2.5 2.5 0 0 1 13.5 16H9a2 2 0 0 1-2-2V6.5Z" fill="none" stroke="currentColor" strokeWidth="1.5" />
                              <path d="M5 12.5H4.5A2.5 2.5 0 0 1 2 10V4.5A2.5 2.5 0 0 1 4.5 2H10a2.5 2.5 0 0 1 2.5 2.5V5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                            </svg>
                            {copied ? '복사됨' : '복사'}
                          </button>
                        </div>
                      </div>
                      <div className="mt-3 text-2xl font-bold leading-9 text-[#F3F4F6]">{item.title}</div>
                      {item.reason ? (
                        <p className="mt-2 text-sm leading-6 text-[#AEB6C5]">{item.reason}</p>
                      ) : null}
                    </article>
                    )
                  })}
                </div>
                {thumbnailTitleResult.safetyCheck?.imageTextRepeated ? (
                  <div className="rounded-2xl border border-[#7F1D1D] bg-[#2A1417] px-4 py-3 text-xs leading-5 text-[#FCA5A5]">
                    이미지 속 텍스트와 제목이 일부 반복될 수 있습니다.
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="mt-5 flex flex-wrap justify-end gap-2">
            {isCaption && captionResult ? (
              <button
                type="button"
                onClick={exportCaptionPdf}
                disabled={isCaptionPdfExporting || !editableCaptionDraft.trim()}
                className="inline-flex rounded-full border border-[#3A414F] bg-[#121821] px-6 py-3 text-sm font-semibold text-[#D1D5DB] transition hover:border-[#6B7280] hover:text-[#F3F4F6] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isCaptionPdfExporting ? '내보내는 중...' : 'PDF로 내보내기'}
              </button>
            ) : null}
            <button
              type="button"
              onClick={isCaption && captionResult ? resetCaptionDraftInputs : isCaption ? handleGenerateCaption : handleGenerateThumbnailTitles}
              disabled={isGenerating || isSavingHistory || Boolean(pendingHistory) || (!isCaption && isThumbnailAnalyzing)}
              className="btn-solid-contrast rounded-full px-6 py-3 text-sm font-semibold transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isGenerating ? '생성 중...' : isCaption && captionResult ? '다시 쓰기' : isCaption ? '초안 생성' : '제목 추천 생성'}
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}

function MainPanel() {
  const { currentStep, activeToolPage, referenceData, currentAccount, currentUser, toolHistory } = useAppState()

  if (activeToolPage) {
    return <ToolPage key={`${currentUser?.id}:${currentAccount?.id}:${activeToolPage}:${toolHistory.selected || 'new'}:${toolHistory.session}`} type={activeToolPage} />
  }

  const hasAnalysisPreview =
    currentStep === 'analyzing' &&
    Boolean(referenceData?.hasAnalysisPreview)

  if (currentStep === 'upload' || (currentStep === 'analyzing' && !hasAnalysisPreview)) {
    return <UploadSection />
  }

  if (currentStep === 'result' || currentStep === 'editor' || hasAnalysisPreview) {
    return <ResultCards />
  }

  return <Editor />
}

function StudioShell() {
  const {
    isVersionModalOpen,
    currentStep,
    activeToolPage,
    toast,
    isLoggedIn,
    isAuthReady,
    entitlementStatus,
    isEntitlementReady,
    refreshEntitlement,
    logout,
    currentUser,
  } = useAppState()
  const isCreatorStudio = activeToolPage === 'creator-tools' || activeToolPage === 'studio'
  // 이름·전화번호: the member this visit has already asked (or found answered).
  const [profileUser, setProfileUser] = useState(null)
  const forcedEntitlementRefreshKeyRef = useRef('')
  // Back from Google sign-in on the studio's first page: reopen the studio page the visitor had open.
  useEffect(() => {
    if (!isAuthReady || !isLoggedIn || !/^\/studio\/?$/.test(window.location.pathname) || new URLSearchParams(window.location.search).has('p')) return
    const saved = getPostAuthRedirectPath('')
    if (!/^\/studio\?/.test(saved)) return
    consumePostAuthRedirectPath()
    window.location.replace(saved)
  }, [isAuthReady, isLoggedIn])
  useEffect(() => {
    if (isAuthReady && !isLoggedIn && isCreatorStudioPath(window.location.pathname)) {
      window.location.replace(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`)
    }
  }, [isAuthReady, isLoggedIn])
  const toastToneClass = {
    loading: 'border-[#2F5F8F] bg-[#102033]/95 text-[#D8E9FF]',
    success: 'border-[#2F6B55] bg-[#10281F]/95 text-[#DCFCE7]',
    error: 'border-[#7F1D1D] bg-[#2A1515]/95 text-[#FECACA]',
  }[toast?.tone || 'success'] || 'border-[#374151] bg-[#12151D]/95 text-[#E5E7EB]'

  useEffect(() => {
    if (isAuthReady && isLoggedIn && isEntitlementReady && !entitlementStatus) {
      void refreshEntitlement()
    }
  }, [entitlementStatus, isAuthReady, isEntitlementReady, isLoggedIn, refreshEntitlement])

  useEffect(() => {
    if (!isAuthReady || !isLoggedIn || !isEntitlementReady || !entitlementStatus) {
      return
    }

    const refreshKey = entitlementStatus?.entitlement?.id || 'no-entitlement'
    if (forcedEntitlementRefreshKeyRef.current === refreshKey) {
      return
    }
    forcedEntitlementRefreshKeyRef.current = refreshKey

    void refreshEntitlement({ silent: true, forceRefresh: true })
  }, [entitlementStatus, entitlementStatus?.entitlement?.id, isAuthReady, isEntitlementReady, isLoggedIn, refreshEntitlement])

  if (!isAuthReady || (!isCreatorStudio && (!isEntitlementReady || (isLoggedIn && !entitlementStatus)))) {
    return (
      <main className="hk-brand relative flex min-h-screen items-center justify-center bg-[#0F1117] px-5 text-[#F3F4F6]">
        <div className="rounded-[24px] border border-[#2F3543] bg-[#121722] px-6 py-5 text-sm text-[#AEB6C5] shadow-[0_18px_50px_rgba(0,0,0,0.32)]">
          작업 공간을 준비하는 중...
        </div>
      </main>
    )
  }

  if (!isLoggedIn) {
    return <LoginScreen returnTo={/^\/studio\/?$/.test(window.location.pathname) && window.location.search ? `/studio${window.location.search}` : ''} />
  }

  // Before the coupon and the studio: a member who has not given a name and phone number yet is asked once.
  const memberId = currentUser?.id || ''
  if (profileUser !== memberId && !memberProfileKnown(memberId)) {
    return <MemberProfileGate key={memberId} user={currentUser} onDone={() => setProfileUser(memberId)} onLogout={logout} />
  }

  if (!isCreatorStudio && entitlementStatus?.error && !entitlementStatus?.hasAccess) {
    const rawErrorText = String(entitlementStatus.error || '')
    const cleanedErrorText = rawErrorText
      .replace(/^\[[^\]]+\]\s*/, '')
      .replace(/\s*·\s*requestId:.+$/i, '')
      .trim()
    const isTransientError = Boolean(entitlementStatus.isTransientError)
    const isAuthExpired = Boolean(entitlementStatus.isAuthExpired)
    const errorTitle = isTransientError
      ? '접근 상태 확인이 지연되고 있어요'
      : isAuthExpired
        ? '로그인 상태를 다시 확인해주세요'
        : '접근 상태를 확인하지 못했어요'
    const errorMessage = isTransientError
      ? '서버 연결이 잠시 불안정해서 이용권 상태를 확인하지 못했습니다. 계정 문제는 아닐 수 있으니 잠시 후 다시 확인해주세요.'
      : isAuthExpired
        ? '로그인 정보가 만료되었거나 브라우저 세션이 꼬였을 수 있습니다. 새로고침 후에도 계속되면 다시 로그인해주세요.'
        : cleanedErrorText || '이용권 정보를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.'
    const panelClassName = isTransientError
      ? 'border-[#334155] bg-[#101826]'
      : isAuthExpired
        ? 'border-[#4B5563] bg-[#151820]'
        : 'border-[#7C2D12] bg-[#1B1512]'
    const titleClassName = isTransientError
      ? 'text-[#BFDBFE]'
      : isAuthExpired
        ? 'text-[#E5E7EB]'
        : 'text-[#FED7AA]'
    const messageClassName = isTransientError
      ? 'text-[#C7D2FE]'
      : isAuthExpired
        ? 'text-[#CBD5E1]'
        : 'text-[#FDBA74]'

    return (
      <main className="hk-brand relative flex min-h-screen items-center justify-center bg-[#0F1117] px-5 text-[#F3F4F6]">
        <div className={`w-full max-w-[440px] rounded-[28px] border px-6 py-6 text-center shadow-[0_24px_70px_rgba(0,0,0,0.42)] ${panelClassName}`}>
          <div className={`text-lg font-bold ${titleClassName}`}>{errorTitle}</div>
          <p className={`mt-3 text-sm leading-6 ${messageClassName}`}>
            {errorMessage}
          </p>
          {entitlementStatus.requestId ? (
            <p className="mt-3 text-xs leading-5 text-[#64748B]">
              문제가 계속되면 이 ID를 전달해주세요: {entitlementStatus.requestId}
            </p>
          ) : null}
          <div className="mt-5 flex flex-col items-center justify-center gap-2 sm:flex-row">
            {isAuthExpired ? (
              <>
                <button
                  type="button"
                  className="inline-flex h-11 min-w-[112px] items-center justify-center rounded-full border border-[#3A414F] bg-[#F8F5EF] px-5 text-sm font-semibold text-[#111827] transition hover:bg-white"
                  onClick={() => {
                    void logout({ localOnly: true })
                  }}
                >
                  다시 로그인
                </button>
                <button
                  type="button"
                  className="inline-flex h-11 min-w-[112px] items-center justify-center rounded-full border border-[#3A414F] bg-[#161B24] px-5 text-sm font-semibold text-[#E5E7EB] transition hover:border-[#6B7280] hover:bg-[#1F2937]"
                  onClick={() => {
                    window.location.reload()
                  }}
                >
                  새로고침
                </button>
              </>
            ) : (
              <button
                type="button"
                className="inline-flex h-11 min-w-[112px] items-center justify-center rounded-full border border-[#3A414F] bg-[#F8F5EF] px-5 text-sm font-semibold text-[#111827] transition hover:bg-white"
                onClick={() => {
                  void refreshEntitlement({ forceRefresh: true })
                }}
              >
                다시 확인
              </button>
            )}
          </div>
        </div>
      </main>
    )
  }

  if (!isCreatorStudio && !entitlementStatus?.hasAccess) {
    window.location.replace('/purchase')
    return null
  }

  if (activeToolPage === 'studio') {
    return <CreatorAccessGate><Suspense fallback={<div className="hk-brand hk-loading">스튜디오 불러오는 중…</div>}><CreatorStudio2 /></Suspense></CreatorAccessGate>
  }

  if (activeToolPage === 'creator-tools') {
    return <CreatorAccessGate><Suspense fallback={<div className="hk-brand hk-loading">도구 불러오는 중…</div>}><CreatorTools /></Suspense></CreatorAccessGate>
  }

  return (
    <AppLayout
      sidebar={<Sidebar />}
      main={<MainPanel />}
      panel={null}
      mobileVariant={!activeToolPage && (currentStep === 'upload' || currentStep === 'analyzing') ? 'upload' : 'default'}
    >
      {toast ? (
        <div className="pointer-events-none fixed left-1/2 top-1/2 z-[60] -translate-x-1/2 -translate-y-1/2 px-4">
          <div className={`min-w-[280px] rounded-[22px] border px-5 py-4 text-center text-sm font-semibold shadow-[0_24px_70px_rgba(0,0,0,0.46)] backdrop-blur-xl ${toastToneClass}`}>
            {toast.message}
          </div>
        </div>
      ) : null}
      {isVersionModalOpen ? <VersionModal /> : null}
    </AppLayout>
  )
}

function StudioApp() {
  return <StudioShell />
}

function SettingsShell() {
  const { isLoggedIn, isAuthReady } = useAppState()

  if (!isAuthReady) {
    return null
  }

  if (!isLoggedIn) {
    return <LoginScreen />
  }

  return <SettingsPage onBack={() => window.location.assign('/studio')} />
}

function SettingsApp() {
  return <SettingsShell />
}

function LoginApp() {
  return <LoginScreen />
}

function SignupApp() {
  return <SignupScreen />
}

function PurchaseApp() {
  return <PurchaseScreen />
}

function IntroApp() {
  return <LandingScreen />
}

function RecommendApp() {
  return <RecommendScreenV2 />
}

export default function App() {
  const pathname = window.location.pathname

  if (/^\/tools\/demo\/?$/.test(pathname)) {
    return <Suspense fallback={<div className="hk-brand hk-loading">시연 화면 준비 중…</div>}><CreatorToolsDemo /></Suspense>
  }
  // 프로필 만들기 is open to anyone, signed in or not.
  if (/^\/profile\/?$/.test(pathname)) {
    return <Suspense fallback={<div className="hk-brand hk-loading">프로필 만들기 준비 중…</div>}><ProfileMaker /></Suspense>
  }
  let content = <IntroApp />

  if (pathname.startsWith('/settings')) {
    // 계정 설정 is not part of the new studio; an old link lands in the studio.
    window.location.replace(`/studio${window.location.search}${window.location.hash}`)
    return null
  } else if (pathname.startsWith('/login')) {
    content = <LoginApp />
  } else if (pathname.startsWith('/signup')) {
    content = <SignupApp />
  } else if (pathname.startsWith('/purchase')) {
    content = <PurchaseApp />
  } else if (isCreatorStudioPath(pathname) || pathname.startsWith('/analyze')) {
    // 대본작업실 and the first creator studio now live inside the new studio; old links and bookmarks land there.
    // The query and hash go along: a Google sign-in comes back here carrying the session in them.
    window.location.replace(`/studio${window.location.search}${window.location.hash}`)
    return null
  } else if (/^\/studio\/?$/.test(pathname)) {
    content = <StudioApp />
  } else if (pathname.startsWith('/recommend')) {
    content = <RecommendApp />
  }

  return (
    <div className="notranslate h-full" translate="no">
      <AppStateProvider>{content}</AppStateProvider>
    </div>
  )
}
