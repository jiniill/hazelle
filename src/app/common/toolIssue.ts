import { LIMITS } from '../../tool-api/limits';
import { sizeText } from './size';
import type { ToolIssue } from '../../engine/script-api';
import { DEVICE_SERVICES, NETWORK, SERVICE_FAILED } from './words';

const RESOURCE = { script: '스크립트', image: '이미지', font: '글꼴', style: '스타일시트', media: '음성·영상', worker: '워커', frame: '외부 화면', connection: '직접 연결', request: '서버 요청', storage: '파일 저장' };

export function toolIssue({ resource, host, method, reason }: ToolIssue): string {
  const title = [RESOURCE[resource], method, host].filter(Boolean).join(' · ');
  const help = () => {
    switch (reason) {
      case 'network': return `신뢰하는 플러그인이라면 설정에서 '${NETWORK}'을 켜 주세요.`;
      case 'undeclared': return '가져올 때 외부 연결 사용을 확인하지 못했어요. 제작자에게 연결 코드를 확인해 달라고 해 주세요.';
      case 'reload': return '외부 연결 설정을 적용하려면 플러그인 화면을 다시 열어 주세요.';
      case 'inline': return '인라인 스크립트에는 이 화면에서 발급한 nonce가 필요해요. HTML 이벤트 속성은 쓸 수 없어요.';
      case 'unsupported':
        if (resource === 'script') return '외부 스크립트는 불러올 수 없어요. 제작자가 라이브러리를 플러그인에 포함해야 해요.';
        if (resource === 'connection') return '직접 연결은 제한돼요. 제작자가 fetch로 GET이나 POST 요청을 보내도록 바꿔야 해요.';
        if (resource === 'worker') return '플러그인이 직접 만든 Blob 워커만 쓸 수 있어요.';
        if (resource === 'frame') return '플러그인 안에 다른 웹 화면을 열 수 없어요.';
        return '이 출처의 파일은 불러올 수 없어요. 플러그인에 포함된 파일이나 허용된 HTTPS 주소를 사용해 주세요.';
      case 'https': return '외부 서버의 HTTPS 주소를 사용해 주세요.';
      case 'private': return '사설망 주소는 중계할 수 없어요. 서버 주소를 확인해 주세요.';
      case 'redirect': return '이동할 수 없는 주소예요. 인증 정보 없이 공개 파일을 받는 경우에만 자동 이동해요.';
      case 'local': return `신뢰하는 서비스라면 플러그인 설정의 '${DEVICE_SERVICES}'에서 주소와 포트를 허용해 주세요.`;
      case 'local-method': return '기기에서 실행하는 서비스에만 이 방식으로 요청할 수 있어요.';
      case 'local-upgrade': return `'${DEVICE_SERVICES}'에서 이 주소의 '수정·삭제 허용'을 눌러 주세요.`;
      case 'local-failed': return SERVICE_FAILED;
      case 'offline': return '서버에 연결하지 못했어요. 네트워크 상태와 주소를 확인해 주세요.';
      case 'quota': return '오늘의 중계 한도에 도달했어요. 내일 다시 시도해 주세요.';
      case 'storage': return `파일 하나는 ${sizeText(LIMITS.binaryValueBytes.value)}, 플러그인 하나는 총 ${sizeText(LIMITS.binaryBytes.value)}까지 저장해요. 계정의 남은 이미지 저장 공간도 확인해 주세요.`;
      case 'failed': return resource === 'storage' ? '저장하지 못했어요. 연결 상태와 파일을 확인해 주세요.' : '요청을 처리하지 못했어요. 서버 주소와 요청 형식을 확인해 주세요.';
    }
  };
  return `${title} · ${help()}`;
}
