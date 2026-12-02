// The public guides (design §6.13). One text for both readers: static.ts writes it into the page for a crawler that
// runs no script, app/guide draws it. A picture is a file under public/guide.

import { RELEASE_FILES, REPOSITORY } from './installation';

// A Hazelle control's name stands in 「」 and is drawn as a button's name; another app's menu stays in quotes.
export const spans = (text: string) => text.split(/「([^」]+)」/).map((part, index) => ({ text: part, control: index % 2 === 1 }));

export type GuideStep = string | { text: string; note?: string; picture?: { src: string; alt: string; caption: string } };
// code: a command to copy as it stands. link: a file or a page on another site.
export type GuideBlock = string | { steps: GuideStep[] } | { list: string[] } | { tip: string } | { warn: string } | { table: { columns: string[]; rows: string[][] } } | { code: string } | { link: { label: string; href: string } };
export type GuideTopic = 'connect' | 'move' | 'feature' | 'install';
export type Guide = {
  path: string;
  topic: GuideTopic;
  title: string;
  line: string;
  // The day it last changed, YYYY-MM-DD: the page's meta, the Article's dateModified and the sitemap's lastmod.
  updated: string;
  needs: string[];
  sections: { id: string; title: string; blocks: GuideBlock[] }[];
  faq: { question: string; answer: string }[];
  end: { title: string; line: string; link: string; label: string };
};

export const GUIDE_INDEX = { path: '/guide', title: '헤이젤 가이드', line: 'API 키 연결, 백업 옮기기, 테마 바꾸기, 대화 프리셋 쓰는 법, 플러그인 공유하는 법, 내 기기에 설치하는 법을 모았어요.' };
// The install guide as the links to it from outside the guides name it: the legal row (short), the first page, 앱 정보.
export const INSTALL_GUIDE = { path: '/guide/install', title: '헤이젤을 내 기기에 설치하는 법', short: '내 기기에 설치' };
export const GUIDE_TOPICS: Record<GuideTopic, string> = { connect: '연결', move: '옮기기', feature: '기능', install: '설치' };
export const GUIDE_WORDS = { path: '가이드', contents: '목차', needs: '준비할 것', faq: '자주 묻는 질문' };

export function guideMeta({ updated }: Guide): string {
  const [year, month, day] = updated.split('-').map(Number);
  return `${year}년 ${month}월 ${day}일 수정`;
}

export const GUIDES: Guide[] = [
  {
    path: '/guide/api-key',
    topic: 'connect',
    title: 'Claude·GPT·Gemini API 키 받는 법',
    line: 'OpenRouter, OpenAI, Anthropic, Google에서 API 키를 받아 헤이젤에 연결해요.',
    updated: '2026-11-06',
    needs: ['키를 받을 제공자 계정', '유료 모델을 쓰려면 결제 수단'],
    sections: [
      {
        id: 'pick',
        title: '제공자 선택하기',
        blocks: [
          {
            table: {
              columns: ['제공자', '쓸 수 있는 모델'],
              rows: [
                ['OpenRouter', 'Claude, GPT, Gemini 등 여러 제공자 모델'],
                ['OpenAI', 'GPT'],
                ['Anthropic', 'Claude'],
                ['Google', 'Gemini'],
              ],
            },
          },
          '키 하나로 여러 모델을 쓰려면 OpenRouter, 특정 제공자 모델만 쓰려면 해당 제공자에서 받아요.',
          { tip: '헤이젤의 키 입력 화면에도 각 제공자의 키 페이지 링크가 있어요.' },
        ],
      },
      {
        id: 'openrouter',
        title: 'OpenRouter에서 받기',
        blocks: [
          {
            steps: [
              'openrouter.ai에 로그인하고 openrouter.ai/settings/keys를 열어요.',
              { text: "'Create API Key'를 눌러 이름과 금액 한도(Credit limit)를 정하고 키를 만들어요.", note: '한도를 정해 두면 키가 유출되어도 한도 이상 결제되지 않아요.' },
              "유료 모델을 쓰려면 'Credits'에서 크레딧을 충전해요.",
            ],
          },
          '무료 모델은 하루 50번까지, 크레딧을 10달러 이상 충전한 계정은 하루 1,000번까지 쓸 수 있어요.',
        ],
      },
      {
        id: 'openai',
        title: 'OpenAI에서 받기',
        blocks: [{ steps: ['platform.openai.com에 로그인하고 platform.openai.com/api-keys를 열어요.', "'Create new secret key'를 눌러 키를 만들어요.", "'Billing'에서 크레딧을 충전해요."] }],
      },
      {
        id: 'anthropic',
        title: 'Anthropic에서 받기',
        blocks: [
          {
            steps: [
              'platform.claude.com에 로그인하고 platform.claude.com/settings/keys를 열어요.',
              "'Create Key'를 누르고 이름을 입력해 키를 만들어요.",
              { text: 'sk-ant-로 시작하는 키를 복사해요.', note: '키는 만들 때 한 번만 보여 줘요. 잃어버리면 새로 만들어요.' },
            ],
          },
          "'Billing'에서 크레딧을 충전해요.",
        ],
      },
      {
        id: 'google',
        title: 'Google에서 받기',
        blocks: [
          { steps: [{ text: 'aistudio.google.com/apikey를 열어요.', note: '처음 열면 약관 동의 후 기본 프로젝트와 키가 만들어져요.' }, "키를 더 만들려면 'Create API key'를 눌러요."] },
          '결제 수단을 연결하지 않으면 일일 한도가 있는 무료 등급으로 쓸 수 있어요.',
        ],
      },
      {
        id: 'connect',
        title: '헤이젤에 키 연결하기',
        blocks: [
          {
            steps: [
              '첫 화면이나 설정 › API 연결에서 「새 연결」을 눌러요.',
              { text: '위쪽 입력 칸에 키를 붙여 넣고 「이 키로 연결하고 모델 선택」을 눌러요.', note: '어느 제공자 키인지 자동으로 인식해요. 목록에서 제공자를 선택해 키를 입력하고 「모델 선택」을 눌러도 돼요.' },
              '모델 목록에서 쓸 모델 오른쪽의 「+」를 눌러 추가해요.',
            ],
          },
          { tip: '키는 암호화해서 저장하고, 서버에는 남기지 않아요.' },
          { warn: '키는 비밀번호처럼 다뤄요. 유출되었다면 제공자의 키 페이지에서 삭제하고 새로 만들어요.' },
        ],
      },
    ],
    faq: [
      { question: '무료로 쓸 수 있나요?', answer: 'OpenRouter의 무료 모델과 Google의 무료 등급은 결제 없이 일일 한도 안에서 쓸 수 있어요.' },
      { question: '키를 잃어버렸어요.', answer: '이미 헤이젤에 연결해 뒀다면 연결 메뉴(「⋯」)의 「키 보기·변경」에서 다시 확인할 수 있어요. 새로 만들어야 한다면 제공자의 키 페이지에서 만든 뒤 같은 곳에서 바꿔요.' },
      { question: '키를 입력했는데 연결이 안 돼요.', answer: '키를 끝까지 복사했는지, 크레딧이 남아 있는지 확인해요.' },
    ],
    end: { title: '키를 받았으면 연결해요', line: '키를 연결하고 모델을 추가하면 대화할 수 있어요.', link: '/connections/new', label: 'API 키 연결하기' },
  },
  {
    path: '/guide/move-from-risu',
    topic: 'move',
    title: 'RisuAI·포켓리스 백업 옮기는 법',
    line: 'RisuAI와 포켓리스의 캐릭터, 채팅, 페르소나, 프롬프트, 모듈을 백업 파일로 헤이젤에 옮겨요.',
    updated: '2026-11-06',
    needs: ['RisuAI나 포켓리스에서 받은 백업 파일'],
    sections: [
      {
        id: 'backup',
        title: '백업 파일 받기',
        blocks: [
          { list: ["RisuAI 앱에서 '로컬 백업 저장'으로 받아요.", "포켓리스에서 '로컬 백업 다운로드'로 받아요.", "risuai.xyz에서 '부분 로컬 백업 저장'으로 받아요. 캐릭터·채팅 이미지까지 옮기려면 '로컬 백업 저장'(전체 백업)도 함께 받아요."] },
          { tip: "risuai.xyz의 전체 백업은 고급 설정에서 'Skip Saving Assets on Web Sync'를 꺼야 이미지가 들어 있어요. 전체 백업만으로는 가져올 수 없어요." },
        ],
      },
      {
        id: 'open',
        title: 'Risu에서 이사 열기',
        blocks: [
          {
            steps: [
              '첫 화면이나 캐릭터 목록의 「+」(추가) 메뉴에서 「Risu에서 이사」를 눌러요.',
              '처음 가져올 때 나오는 안내를 읽고 「확인했어요」를 눌러요.',
              { text: '「파일 가져오기」로 백업 파일을 선택하고 「백업 읽기」를 눌러요.', picture: { src: '/guide/move-dialog.png', alt: 'Risu에서 이사 창의 백업 파일 칸', caption: 'Risu에서 이사 창. 백업 파일 칸에서 파일을 선택해요.' } },
            ],
          },
          { warn: '제작자가 RisuAI에서만 쓰도록 배포한 봇은 가져오지 마세요.' },
        ],
      },
      {
        id: 'pick',
        title: '가져올 항목 선택하기',
        blocks: ['캐릭터, 페르소나, 프롬프트, 모듈에서 빼고 싶은 항목만 선택을 해제하고 「가져오기」를 눌러요.', "가져온 적 있는 캐릭터와 모듈은 '이미 있음'으로 표시되어, 새 백업을 열면 새 항목만 가져와요.", { tip: '중간에 끊겨도 「다시 시도」를 누르면 멈춘 곳부터 이어서 가져와요.' }],
      },
      {
        id: 'what',
        title: '옮겨지는 것과 아닌 것',
        blocks: [
          {
            table: {
              columns: ['항목', '옮겨지나요'],
              rows: [
                ['캐릭터, 채팅, 기본 장기 기억(HypaV2·V3, SupaMemory), 페르소나', '옮겨져요'],
                ['프롬프트, 모듈', '옮겨져요'],
                ['HypaPlus, LIBRA 같은 장기 기억 플러그인이 쌓은 기억', '안 옮겨져요'],
                ['포켓리스의 모델·메모리 프리셋과 키 풀', '안 옮겨져요'],
              ],
            },
          },
          'Risu 기본 장기 기억이 있던 채팅은 켜진 채로 옮겨지고, 없던 채팅은 꺼진 채로 시작해요.',
        ],
      },
    ],
    faq: [
      { question: '중간에 끊기면 처음부터 다시 해야 하나요?', answer: '「다시 시도」를 누르면 멈춘 곳부터 이어서 가져와요.' },
      { question: '가져온 적 있는 캐릭터를 다시 가져오면 어떻게 되나요?', answer: "'이미 있음'으로 표시되어 건너뛰고, 새로 추가된 항목만 가져와요." },
      { question: '옮긴 채팅의 장기 기억은요?', answer: 'Risu 기본 장기 기억이 있던 채팅은 켜진 채로 옮겨지고, 없던 채팅은 꺼진 채로 시작해요. 켜면 오래된 대화가 충분히 쌓여 있을 때 기록으로 정리해요.' },
    ],
    end: { title: '옮긴 다음에는 모델을 연결해요', line: '대화하려면 모델을 연결해야 해요.', link: '/connections/new', label: 'API 키 연결하기' },
  },
  {
    path: '/guide/themes',
    topic: 'feature',
    title: '채팅 화면 테마 바꾸는 법',
    line: '클로드, 디스코드, 슬랙, 카카오톡 테마로 채팅 화면의 모양을 바꿔요.',
    updated: '2026-11-14',
    needs: ['테마를 바꿀 기기. 테마는 기기마다 따로 저장돼요.'],
    sections: [
      {
        id: 'pick',
        title: '테마 고르기',
        blocks: [{ steps: ['「설정」에서 「테마」를 눌러요.', '원하는 테마 카드를 골라요. 고르면 바로 바뀌어요.'] }, '고른 테마는 계정이 아니라 지금 쓰는 기기에만 저장돼요. 휴대폰과 컴퓨터에서 서로 다른 테마를 쓸 수 있어요.'],
      },
      {
        id: 'looks',
        title: '테마마다 다른 모양',
        blocks: [
          {
            table: {
              columns: ['테마', '모양'],
              rows: [
                ['기본', '얼굴과 이름 아래로 글이 이어져요. 책처럼 읽는 화면이에요.'],
                ['클로드', '얼굴과 이름 없이 글만 이어지고, 내 말은 오른쪽 상자에 담겨요. 한 줄 입력창 아래에 도구와 모델이 있어요.'],
                ['디스코드', '메시지마다 얼굴, 이름, 시간이 붙고 채팅 목록은 # 채널처럼 보여요.'],
                ['슬랙', '왼쪽 메뉴에 이름이 붙고, 입력창 도구가 글 쓰는 칸 위에 있어요.'],
                ['카카오톡', '말풍선으로 주고받아요. 내 말은 노란 말풍선이에요.'],
              ],
            },
          },
          '테마를 고르면 밝은 모드·어두운 모드도 함께 바뀌어요. 디스코드는 어두운 모드, 클로드·슬랙·카카오톡은 밝은 모드로 시작해요.',
          '「디스플레이」에서 모드를 바꾸면 테마마다 따로 저장돼요. 기본 테마를 고르면 기본에서 쓰던 모드로 돌아와요.',
        ],
      },
      {
        id: 'letters',
        title: '글꼴과 읽기 폭',
        blocks: ['기본을 뺀 네 테마는 저마다 정해진 글꼴, 글자 크기, 줄 간격, 읽기 폭으로 시작해요.', '그 테마를 쓰는 동안 바꾼 값은 테마마다 따로 저장돼요. 다른 테마를 쓰다 돌아와도 그대로예요.'],
      },
      {
        id: 'colors',
        title: '배경과 글자 색 따로 고르기',
        blocks: ['「디스플레이」의 배경, 글자, 대사, 강조 색은 어느 테마에서나 고를 수 있어요.', '배경을 고르면 테마의 바탕색 대신 고른 색이 쓰여요.'],
      },
      {
        id: 'split',
        title: '카카오톡의 말풍선 나누기',
        blocks: ['카카오톡 테마만 응답을 문단마다 말풍선으로 나눠요.', '응답 하나를 말풍선 하나로 보려면 「테마」 화면의 「말풍선 나누기」를 꺼요.', '「말풍선 나누기」 스위치는 카카오톡을 골랐을 때만 나와요.'],
      },
    ],
    faq: [
      { question: '테마를 바꾸면 채팅 내용도 바뀌나요?', answer: '아니요. 보이는 모양만 바뀌고 채팅과 캐릭터는 그대로예요.' },
      { question: '다른 기기에서도 같은 테마로 보이나요?', answer: '아니요. 계정에 저장되지 않아서 기기마다 따로 골라야 해요.' },
      { question: '원래 모양으로 돌아가려면요?', answer: '「테마」에서 「기본」을 골라요.' },
    ],
    end: { title: '테마를 골라 보세요', line: '고르면 바로 바뀌고, 언제든 「기본」으로 돌아갈 수 있어요.', link: '/settings/theme', label: '테마 고르기' },
  },
  {
    path: '/guide/chat-presets',
    topic: 'feature',
    title: '대화 프리셋 저장하고 쓰는 법',
    line: '대화 모델, 프롬프트, 토글 값, 번역 여부를 묶어 두고 한 번에 바꿔요.',
    updated: '2026-11-23',
    needs: ['대화 모델이 설정된 채팅이 필요해요. 대화 모델이 없으면 프리셋을 저장할 수 없어요.', '프롬프트를 쓰는 채팅이어야 해요. 프롬프트를 쓰지 않는 채팅에서도 저장할 수 없어요.'],
    sections: [
      {
        id: 'about',
        title: '프리셋에 담기는 것',
        blocks: [
          '모델마다 잘 맞는 프롬프트와 토글 값, 번역 여부가 달라요. 대화 프리셋에 묶어 두면 모델을 바꿀 때마다 하나씩 다시 맞출 필요가 없어요. 예를 들어 한국어로 대화하는 모델용 묶음과 영어로 대화하고 번역해서 읽는 모델용 묶음을 따로 저장해 둘 수 있어요.',
          {
            table: {
              columns: ['담기는 항목', '적용 범위'],
              rows: [
                ['대화 모델', '지금 채팅에만 적용돼요'],
                ['프롬프트', '지금 채팅에만 적용돼요'],
                ['프롬프트의 토글 값', '같은 캐릭터의 다른 채팅에도 같이 바뀌어요'],
                ['번역 켬·끔', '지금 채팅에만 적용돼요'],
              ],
            },
          },
          { tip: '페르소나, 삽화, 모듈, 보조 모델은 담기지 않아요. 글꼴과 색 같은 보기 설정은 디스플레이 프리셋이 따로 있어요.' },
        ],
      },
      {
        id: 'save',
        title: '프리셋 저장하기',
        blocks: [
          { steps: ['채팅 화면 위쪽의 모델 버튼을 눌러요.', '메뉴 맨 위의 「대화 프리셋 저장·관리」를 눌러요.', '「대화 프리셋」 창에서 「프리셋으로 저장」을 눌러요.', '이름을 적고 저장해요.'] },
          '지금 채팅이 쓰는 모델, 프롬프트, 토글 값, 번역 여부가 그대로 저장돼요. 계정에 저장되므로 다른 기기에서도 같은 프리셋이 보여요.',
          { warn: '대화 모델이 없거나 프롬프트를 쓰지 않는 채팅에서는 저장할 수 없어요. 창에 그 까닭이 나와요.' },
        ],
      },
      {
        id: 'apply',
        title: '프리셋 골라 쓰기',
        blocks: [
          { steps: ['채팅 화면 위쪽의 모델 버튼을 눌러요.', '메뉴 맨 위에 나오는 프리셋 가운데 원하는 항목을 눌러요.'] },
          '프리셋 이름 아래에 모델, 프롬프트, 번역 켬·끔이 한 줄로 보여요. 누르면 지금 채팅에 바로 적용돼요. 지금 채팅의 네 가지가 어떤 프리셋과 같으면 체크 표시가 붙고, 모델 버튼에 모델 이름 대신 프리셋 이름이 보여요.',
          { tip: '잘못 골랐다면 알림의 「되돌리기」를 눌러요. 프리셋을 고르기 전의 네 가지 설정으로 돌아가요.' },
        ],
      },
      {
        id: 'manage',
        title: '프리셋 관리하기',
        blocks: [
          { steps: ['채팅 화면 위쪽의 모델 버튼을 누르고 「대화 프리셋 저장·관리」로 들어가요.', '「대화 프리셋」 창에서 관리할 프리셋의 ⋯ 메뉴를 눌러요.', '원하는 메뉴를 골라요.'] },
          {
            table: {
              columns: ['메뉴', '하는 일'],
              rows: [
                ['이름 바꾸기', '프리셋 이름을 바꿔요.'],
                ['현재 설정으로 덮어쓰기', '지금 채팅의 네 가지 설정으로 프리셋을 덮어써요.'],
                ['위로 옮기기, 아래로 옮기기', '프리셋 순서를 바꿔요.'],
                ['삭제', '프리셋을 지워요. 알림의 되돌리기로 되살릴 수 있어요.'],
              ],
            },
          },
          '프리셋을 덮어써도 이미 그 프리셋을 골랐던 채팅은 바뀌지 않아요. 프리셋은 고르는 순간의 값을 채팅에 복사해 넣는 방식이에요.',
        ],
      },
      {
        id: 'notice',
        title: '쓸 때 알아 둘 점',
        blocks: [
          '프리셋은 번역을 켤지 끌지만 담아요. 응답 번역이나 내 메시지 번역 같은 번역 대상과 번역 모델은 담지 않아요. 번역을 켜는 프리셋을 골랐는데 자동 번역 스위치가 모두 꺼져 있으면 알림이 알려 줘요. 이때는 입력창의 「번역」에서 켤 수 있어요.',
          { warn: '대화 모델, 프롬프트, 번역은 지금 채팅에만 적용돼요. 토글 값은 캐릭터에 저장되므로 같은 캐릭터의 다른 채팅에도 같이 바뀌어요.' },
          '프리셋의 모델을 추가한 모델에서 뺐거나 프롬프트를 삭제하면 그 프리셋은 고를 수 없어요. 프리셋에 까닭이 표시되고, 다른 모델이나 프롬프트로 몰래 바꿔 적용하지 않아요.',
        ],
      },
    ],
    faq: [
      { question: '프리셋을 몇 개까지 만들 수 있나요?', answer: '정해진 개수 제한은 없어요. 자주 쓰는 조합만큼 만들어 두고, ⋯ 메뉴의 「위로 옮기기」와 「아래로 옮기기」로 순서를 정리할 수 있어요.' },
      { question: '다른 기기에서도 같은 프리셋이 보이나요?', answer: '네. 대화 프리셋은 계정에 저장돼서 다른 기기에서도 같은 프리셋을 그대로 쓸 수 있어요.' },
      { question: '프리셋을 덮어쓰면 이미 적용한 채팅도 바뀌나요?', answer: '아니요. 「현재 설정으로 덮어쓰기」로 프리셋을 고쳐도 이미 골랐던 채팅은 바뀌지 않아요. 프리셋은 고르는 순간에 값을 복사해 넣기 때문이에요.' },
      { question: '페르소나나 화면 보기 설정도 같이 저장되나요?', answer: '아니요. 대화 프리셋에는 대화 모델, 프롬프트, 토글 값, 번역 켬·끔만 담겨요. 페르소나, 삽화, 모듈, 보조 모델은 담기지 않고, 글꼴과 색 같은 보기 설정은 디스플레이 프리셋이 따로 있어요.' },
    ],
    end: { title: '채팅에서 바로 묶어 보세요', line: '자주 쓰는 모델과 프롬프트 조합을 프리셋으로 저장해 두세요.', link: '/', label: '채팅 열기' },
  },
  {
    path: '/guide/plugin-share',
    topic: 'feature',
    title: '플러그인 공유하고 받는 법',
    line: '직접 만든 플러그인을 링크로 게시하거나 둘러보기에 올려요. 받은 플러그인은 새 버전이 나오면 업데이트할 수 있어요.',
    updated: '2026-11-29',
    needs: ['헤이젤 계정. 손님 모드에서는 게시할 수 없어요.', '직접 만든 헤이젤 플러그인. 게시하려면 파일의 //@author가 내 아이디와 같아야 해요.'],
    sections: [
      {
        id: 'publish',
        title: '플러그인 게시하기',
        blocks: [
          {
            steps: [
              '「설정」에서 「플러그인」을 열고 게시할 플러그인을 눌러요.',
              '플러그인 화면 오른쪽 위의 「⋯」에서 「게시」를 눌러요.',
              { text: '「바뀐 점」에 이 버전의 설명을 적고 「게시」를 눌러요.', note: '120자까지 적을 수 있고, 비워 둬도 돼요.' },
              { text: '처음 게시할 때 나오는 안내를 읽고 「동의하고 계속」을 눌러요.', note: '링크를 받은 사람은 플러그인의 코드도 볼 수 있어요.' },
              '만들어진 링크를 「복사」해서 전해요.',
            ],
          },
          { tip: '「새 플러그인」에서 만든 플러그인은 「적용」한 뒤 편집 화면의 「⋯」에서도 게시할 수 있어요.' },
          { warn: '링크는 # 뒤까지 모두 복사해야 열려요. # 뒤가 플러그인을 여는 키예요.' },
          'Risu 플러그인은 게시할 수 없어요. 「내보내기」로 파일을 저장해 전해 주세요.',
        ],
      },
      {
        id: 'list',
        title: '둘러보기에 올리기',
        blocks: [
          '링크를 아는 사람만 받게 하려면 여기까지면 돼요. 누구나 찾아서 받게 하려면 같은 「게시」 화면에서 둘러보기에 올려요.',
          {
            steps: [
              '「게시」 화면에서 「둘러보기에 올리기」를 켜요.',
              { text: '「나타나는 곳」에서 플러그인이 보이는 자리를 하나 선택해요.', note: '카드의 이미지와 둘러보기의 분류가 돼요.' },
              { text: '「한 줄 소개」와 「자세한 소개」를 적어요.', note: '한 줄 소개는 60자, 자세한 소개는 1,000자까지 적을 수 있어요.' },
              { text: '「스크린샷 추가」로 화면을 4장까지 올려요.', note: '첫 번째 스크린샷이 카드에 보여요. 올리지 않으면 나타나는 곳의 이미지가 대신 보여요.' },
              '오른쪽 「카드 미리보기」를 확인하고 「게시」를 눌러요.',
            ],
          },
          { warn: '둘러보기에 올리면 플러그인 이름, 한 줄 소개, 내 아이디가 공개돼요. 누구나 플러그인을 받아 코드를 볼 수 있어요.' },
          { tip: '「둘러보기에서 내리기」를 누르면 둘러보기에서만 빠지고 링크는 그대로 열려요.' },
        ],
      },
      {
        id: 'browse',
        title: '둘러보기에서 찾아 받기',
        blocks: [
          {
            steps: [
              '「설정」의 「플러그인」에서 「둘러보기」를 눌러요.',
              { text: '이름이나 제작자로 검색하거나, 나타나는 곳으로 걸러요.', note: '「권한 없는 것만」을 켜면 아무 권한도 요구하지 않는 플러그인만 보여요.' },
              '카드를 누르면 스크린샷, 소개, 권한, 바뀐 점을 볼 수 있어요.',
              '「받기」를 누르고 설치 창에서 사용처를 선택한 뒤 「받기」를 눌러요.',
            ],
          },
          '이미 받은 플러그인은 카드에 「설치됨」이, 새 버전이 나온 플러그인은 「업데이트」가 보여요.',
          { tip: '「공식」 표시는 운영자가 올린 플러그인이에요.' },
        ],
      },
      {
        id: 'take',
        title: '링크로 받기',
        blocks: [
          {
            steps: [
              '받은 링크를 열어요. 이름, 버전, 제작자, 권한, 바뀐 점이 보여요.',
              '「헤이젤로 가져오기」를 눌러요. 로그인하지 않았다면 로그인한 뒤에 이어져요.',
              { text: '설치 창에서 사용처를 선택하고 「받기」를 눌러요.', note: '「항상」은 모든 채팅에 켜요. 「사용 안 함」으로 받고 나중에 플러그인 화면에서 켜도 돼요.' },
            ],
          },
          '같은 이름과 제작자의 플러그인이 있으면 덮어쓸지 물어봐요.',
          { tip: '「파일로 받기」는 플러그인 파일만 저장해요. 파일로 가져온 플러그인은 업데이트 안내를 받지 않아요.' },
        ],
      },
      {
        id: 'update',
        title: '새 버전으로 업데이트하기',
        blocks: [
          '둘러보기나 링크로 받은 플러그인은 제작자가 새 버전을 게시하면 플러그인 목록에 「업데이트」 표시가 붙어요.',
          {
            steps: [
              '「설정」의 「플러그인」에서 표시가 붙은 플러그인을 눌러요.',
              '맨 위 안내에서 새 버전과 바뀐 점을 확인하고 「업데이트」를 눌러요.',
              { text: '창에서 버전과 새 권한을 확인하고 「업데이트」를 눌러요.', note: '새 버전이 권한을 더 요구할 때만 새 권한이 보여요.' },
            ],
          },
          { tip: '업데이트한 직후 알림의 「이전 버전으로」를 누르면 업데이트 전 버전으로 돌아가요.' },
          { warn: '받은 뒤 코드를 직접 고친 플러그인은 업데이트하면 고친 내용을 덮어써요. 업데이트 창에서 알려 줘요.' },
        ],
      },
      {
        id: 'again',
        title: '새 버전 게시하고 링크 끊기',
        blocks: [
          '플러그인을 고친 뒤 같은 「게시」 화면에서 「새 버전 게시」를 누르면 링크는 그대로이고 내용만 새 버전으로 바뀌어요.',
          '「링크 끊기」를 누르면 링크가 더 이상 열리지 않아요. 내 링크는 「설정」의 「계정」에 있는 「공유한 링크」에서도 한 번에 볼 수 있어요.',
          {
            table: {
              columns: ['링크 상태', '받은 사람에게 일어나는 일'],
              rows: [
                ['제작자가 링크를 끊음', '플러그인은 그대로 쓸 수 있고 업데이트만 받지 못해요.'],
                ['신고로 보류됨', '운영자가 확인하는 동안 업데이트를 받지 못해요.'],
                ['운영자가 내림', '받은 플러그인이 휴지통으로 옮겨지고 알림이 나와요.'],
              ],
            },
          },
        ],
      },
    ],
    faq: [
      { question: '게시 화면에 게시 버튼이 없어요.', answer: "플러그인 파일의 //@author가 내 아이디와 달라서예요. 화면에 '제작자가 …인 플러그인만 게시할 수 있어요.'라고 나와요. 다른 사람이 만든 플러그인은 게시할 수 없어요." },
      { question: '링크를 끊으면 이미 받은 사람의 플러그인도 사라지나요?', answer: '아니요. 받은 플러그인은 그대로 남고, 새 버전만 받지 못해요.' },
      { question: '업데이트하면 플러그인 설정과 데이터가 삭제되나요?', answer: '아니요. 코드만 새 버전으로 바뀌고, 어디에 켜 두었는지도 그대로예요.' },
      { question: '받은 플러그인의 코드를 볼 수 있나요?', answer: '네. 플러그인 화면의 「⋯」에서 「코드 편집」을 누르면 볼 수 있고, 고쳐 쓸 수도 있어요.' },
    ],
    end: { title: '플러그인을 게시해 보세요', line: '플러그인 화면의 「⋯」에서 「게시」를 누르면 링크가 만들어져요.', link: '/plugins', label: '플러그인 열기' },
  },
  {
    path: INSTALL_GUIDE.path,
    topic: 'install',
    title: INSTALL_GUIDE.title,
    line: '윈도우, 도커, 안드로이드(Termux)에 헤이젤을 직접 설치하고, 업데이트하고, 백업해요.',
    updated: '2026-12-02',
    needs: ['윈도우 PC, Docker Desktop을 설치한 컴퓨터, Termux를 설치한 안드로이드 폰 중 하나'],
    sections: [
      {
        id: 'pick',
        title: '설치 방법 고르기',
        blocks: [
          {
            table: {
              columns: ['방법', '미리 필요한 것', '설치', '업데이트'],
              rows: [
                ['윈도우 (도커 없이)', '없음', 'zip 풀고 더블클릭', '켤 때 물어보면 Y'],
                ['도커', 'Docker Desktop', '명령어 한 줄', '같은 명령어 다시'],
                ['안드로이드 (Termux)', 'Termux 앱', '명령어 한 줄', '같은 명령어 다시'],
              ],
            },
          },
          '도커를 모르면 윈도우 방법으로 시작해요. 설치 없이 바로 쓰려면 hazelle.app을 열면 돼요.',
          '어느 방법이든 처음 열면 비밀번호를 정해요. 혼자 쓰는 동안은 회원가입도 아이디도 없이 그 비밀번호로만 열어요.',
          { tip: '다른 사람과 함께 쓰려면 설정 › 운영에서 가입 정원을 올려요. 손님 모드와 아이디로 가입하기가 열려요.' },
        ],
      },
      {
        id: 'windows',
        title: '윈도우에 설치하기',
        blocks: [
          { link: { label: 'hazelle-windows-x64.zip 받기', href: `${RELEASE_FILES}/hazelle-windows-x64.zip` } },
          {
            steps: [
              '받은 zip을 원하는 곳에 풀어요. hazelle 폴더가 생겨요.',
              { text: 'hazelle 폴더의 start-hazelle.bat을 더블클릭해요.', note: "처음 실행할 때 윈도우가 경고 창을 띄우면 '실행'(또는 '추가 정보' → '실행')을 눌러요." },
              '브라우저에서 localhost:8080이 열리면 비밀번호를 정해요.',
            ],
          },
          '검은 창이 헤이젤이에요. 창을 닫으면 헤이젤도 꺼져요. 이미 켜져 있을 때 start-hazelle.bat을 다시 실행하면 브라우저만 열려요.',
          '데이터는 hazelle 폴더 안의 data 폴더에 쌓여요.',
          '켤 때마다 새 버전이 있는지 확인해요. 있으면 검은 창에 현재 버전과 최신 버전이 나와요. Y를 입력하고 Enter를 누르면 새 버전을 받아서 켜요. N을 누르면 지금 버전으로 켜요. data 폴더와 start-hazelle.bat에 넣은 설정은 그대로 남아요.',
          { tip: '8080 포트를 다른 프로그램이 쓰고 있으면 start-hazelle.bat을 메모장으로 열고 cd로 시작하는 줄 아래에 set PORT=8081을 넣어요.' },
        ],
      },
      {
        id: 'docker',
        title: '도커로 설치하기',
        blocks: [
          'Docker Desktop을 설치하고 켠 다음 아래 명령어를 실행해요. 헤이젤을 설치해 켠 뒤 브라우저까지 열어 줘요.',
          '윈도우 (PowerShell)',
          { code: `iex ([Text.Encoding]::UTF8.GetString((iwr -useb ${RELEASE_FILES}/install-docker.ps1).Content))` },
          'macOS, 리눅스',
          { code: `curl -fsSL ${RELEASE_FILES}/install-docker.sh | sh` },
          '설정 파일은 홈 폴더의 hazelle-docker에, 데이터는 도커 볼륨 hazelle_data에 있어요. 업데이트할 때는 같은 명령어를 다시 실행해요. 데이터는 그대로 남아요.',
          '다른 곳으로 자동 백업하기, 복원, 그 밖의 설정은 README에 있어요.',
          { link: { label: 'README의 Self-hosting (영어)', href: `${REPOSITORY}#self-hosting` } },
        ],
      },
      {
        id: 'android',
        title: '안드로이드에 설치하기 (Termux)',
        blocks: [
          { steps: ['F-Droid나 GitHub에서 Termux를 받아요. 받는 곳은 termux.dev에 있어요.', 'Termux에서 아래 명령어를 실행해요. Node.js 설치부터 헤이젤 실행까지 한 번에 하고, 끝나면 브라우저가 열려요.'] },
          { code: `curl -fsSL ${RELEASE_FILES}/install.sh | sh` },
          '다음부터는 Termux에서 sh ~/hazelle/start로 켜요. 끌 때는 Termux에서 Ctrl + C를 눌러요. 데이터는 ~/hazelle/data에 있어요.',
          '업데이트할 때는 헤이젤을 끄고 같은 명령어를 다시 실행해요. 데이터는 그대로 남아요.',
          { tip: "화면이 꺼져도 헤이젤이 계속 실행되도록, 켤 때 Termux의 절전 방지(wake lock)가 함께 켜져요. 그래도 꺼지면 폰 설정에서 Termux의 배터리 사용을 '제한 없음'으로 바꿔요." },
          'Node.js 24 이상이 설치된 리눅스나 macOS에서도 같은 명령어로 설치할 수 있어요.',
        ],
      },
      {
        id: 'differences',
        title: 'hazelle.app과 다른 점',
        blocks: [
          {
            list: [
              '용량 한도와 하루 중계 한도가 없어요.',
              '게시판과 헤이젤 나우는 hazelle.app에서 열려요. 새 소식과 질문은 그곳에 모여요.',
              '공유 링크가 없어요. 캐릭터는 파일로 내보내서 주고받아요.',
              "약관 대신, 외부로 보내는 정보는 설정 › 계정 › 앱 정보의 '밖으로 나가는 정보'에 적어 두었어요.",
              '새 버전이 나오면 설정 › 계정 › 앱 정보에서 알려 줘요.',
            ],
          },
        ],
      },
      {
        id: 'backup',
        title: '백업하기',
        blocks: [
          '헤이젤은 매일 모든 데이터를 백업해요. 이 백업은 data 폴더와 같은 디스크에 있어서, 디스크가 고장 나면 함께 사라져요. 다른 곳에도 복사해 두세요.',
          {
            list: [
              '윈도우, Termux: 설정 › 운영의 「백업 폴더」에 폴더 경로를 넣어요. 매일 만든 백업을 그 폴더에도 복사해요. USB, 외장 디스크, OneDrive나 구글 드라이브의 동기화 폴더처럼 다른 디스크에 있는 폴더를 정해요.',
              '도커: README의 Backups(영어)를 보고 rclone 자동 복사를 켜요.',
              '계정 하나: 설정 › 계정 › 백업의 전체 백업으로 계정의 모든 것을 zip 하나로 저장할 수 있어요.',
            ],
          },
          { tip: 'Termux에서는 termux-setup-storage를 한 번 실행한 다음 /storage/emulated/0/헤이젤 백업처럼 폰 저장소의 폴더를 넣어요.' },
          '계정 설정에서 지난 일주일 안의 시점으로 되돌릴 수도 있어요. 이것도 같은 디스크에 있는 백업으로 되돌리는 거예요.',
          '백업 안의 대화와 캐릭터는 암호화되어 있어요. 다른 곳에 복사해도 비밀번호나 복구 키 없이는 읽을 수 없어요.',
        ],
      },
      {
        id: 'restore',
        title: '백업 폴더에서 복원하기',
        blocks: [
          {
            steps: [
              '헤이젤을 꺼요.',
              'data 폴더의 이름을 data-old로 바꿔요.',
              { text: '백업 폴더에서 이름이 숫자로 시작하는 폴더 중 숫자가 가장 큰 것을 골라요.', note: '그 폴더가 가장 최근 백업이에요.' },
              '아래 명령어의 <백업 폴더>와 <고른 폴더>를 실제 경로와 이름으로 바꿔 실행해요.',
              '헤이젤을 켜고 비밀번호로 다시 로그인해요.',
            ],
          },
          '윈도우 (hazelle 폴더에서 연 명령 프롬프트)',
          { code: 'node\\node.exe app\\dist\\server\\restore-cli.js "<백업 폴더>\\<고른 폴더>" data' },
          'Termux',
          { code: 'node ~/hazelle/app/dist/server/restore-cli.js "<백업 폴더>/<고른 폴더>" ~/hazelle/data' },
          { warn: '복원이 끝나기 전에는 헤이젤을 켜지 마세요. 복원이 잘 되었으면 data-old는 지워도 돼요.' },
        ],
      },
      {
        id: 'models',
        title: '로컬 모델 연결하기',
        blocks: [
          "Ollama, LM Studio, koboldcpp를 기본 포트로 켜 두면 「새 연결」 화면 맨 위 '이 컴퓨터의 모델 서버'에 나와요. 누르면 바로 연결돼요.",
          '목록에 나오지 않으면 「직접 연결」에서 주소를 이렇게 넣어요.',
          {
            table: {
              columns: ['모델 서버', '윈도우, Termux', '도커'],
              rows: [
                ['Ollama', 'http://localhost:11434/v1', 'http://host.docker.internal:11434/v1'],
                ['LM Studio', 'http://localhost:1234/v1', 'http://host.docker.internal:1234/v1'],
                ['koboldcpp', 'http://localhost:5001/v1', 'http://host.docker.internal:5001/v1'],
              ],
            },
          },
          '다른 포트의 모델 서버를 쓰려면, 윈도우에서는 start-hazelle.bat의 cd로 시작하는 줄 아래에 쓸 주소를 전부 적어 넣어요. 도커에서는 README의 Local models(영어)를 봐요.',
          { code: 'set HAZELLE_LOCAL_PROVIDERS=localhost:11434,localhost:1234,localhost:5001,localhost:8000' },
          { tip: '도커에서는 모델 서버가 같은 컴퓨터의 다른 프로그램에서 오는 접속도 받아야 해요. Ollama는 OLLAMA_HOST=0.0.0.0으로 실행하고, LM Studio는 로컬 네트워크 접속을 허용하는 스위치를 켜요.' },
        ],
      },
      {
        id: 'devices',
        title: '폰이나 다른 기기에서 쓰기',
        blocks: [
          '로그인과 암호화는 https 주소이거나 같은 기기의 localhost에서만 돼요. 그래서 다른 기기에서 http://192.168.x.x:8080으로 열면 쓸 수 없어요.',
          'Tailscale(tailscale.com)을 쓰면 https 주소를 쉽게 만들 수 있어요.',
          {
            steps: [
              '헤이젤을 설치한 컴퓨터와 폰에 Tailscale을 설치하고 같은 계정으로 로그인해요.',
              { text: '컴퓨터의 터미널에서 tailscale serve --bg 8080을 실행해요.', note: 'HTTPS를 켜라는 안내가 나오면 따라 해요.' },
              '화면에 나온 https 주소(컴퓨터 이름.tailnet 이름.ts.net)를 폰에서 열어요.',
            ],
          },
          '주소가 다르면 다른 사이트로 취급돼요. 그래서 폰에서는 처음에 한 번 다시 로그인해야 해요.',
        ],
      },
    ],
    faq: [
      { question: '설치하지 않고도 쓸 수 있나요?', answer: '네. hazelle.app을 열면 설치 없이 바로 쓸 수 있어요.' },
      { question: '업데이트하면 데이터가 지워지나요?', answer: '아니요. 어느 방법이든 프로그램만 새 버전으로 바뀌고 데이터는 그대로 남아요.' },
      { question: '비밀번호를 잊어버렸어요.', answer: '처음에 받은 복구 키 파일로 다시 열 수 있어요. 비밀번호와 복구 키를 모두 잃어버리면 아무도 복구할 수 없어요.' },
    ],
    end: { title: '지난 버전도 받을 수 있어요', line: '윈도우 zip과 설치 스크립트는 새 버전이 나올 때마다 함께 올라와요.', link: `${REPOSITORY}/releases`, label: '버전 목록 열기' },
  },
];
