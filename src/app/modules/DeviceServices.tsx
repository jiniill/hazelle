import { useState, useSyncExternalStore } from 'react';
import { DEVICE_SERVICES, NETWORK, SERVICE_EDIT, SERVICE_FAILED } from '../common/words';
import { useSession } from '../session';
import { Button, Disclosure, Row, SettingGroup, SettingRow, Stack, Text, TextField } from '../ui';

const ERRORS = {
  invalid: 'http나 https로 시작하는 localhost 또는 127.0.0.1 주소에 포트까지 입력해 주세요. 경로나 헤이젤 주소는 쓸 수 없어요.',
  provider: '운영자가 등록한 서버 주소예요. 이 설정 없이 헤이젤 서버를 통해 연결돼요.',
  disabled: `'${NETWORK}'이 켜져 있는지와 플러그인 상태를 확인해 주세요.`,
  unavailable: '브라우저에 권한을 저장하지 못했어요. 사이트 데이터 설정을 확인해 주세요.',
};

export function DeviceServices({ module, file, enabled }: { module: string; file: string; enabled: boolean }) {
  const { localServices } = useSession();
  useSyncExternalStore(localServices.subscribe, localServices.snapshot);
  const origins = localServices.list(module, file);
  const [address, setAddress] = useState('');
  const [problem, setProblem] = useState<string>();
  const [checking, setChecking] = useState<string>();
  const [result, setResult] = useState<{ origin: string; status: number | null }>();

  function change(origin: string, allow: boolean) {
    const error = localServices.set(module, file, origin, allow);
    setProblem(error ? ERRORS[error] : undefined);
    if (!error && allow) setAddress('');
    setResult(undefined);
  }

  async function check(origin: string) {
    setChecking(origin);
    const status = await localServices.test(module, file, origin);
    setResult({ origin, status });
    setChecking(undefined);
  }

  return (
    <Disclosure label={DEVICE_SERVICES}>
      <Stack gap="related">
        {enabled ? (
          <>
            <TextField
              label="서비스 주소"
              kind="key"
              value={address}
              onChange={(text) => { setAddress(text); setProblem(undefined); }}
              placeholder="http://127.0.0.1:11434"
              help="localhost나 127.0.0.1 주소에 포트까지 입력해 주세요. 이 브라우저에만 저장되고, 플러그인 코드가 바뀌면 다시 허용해야 해요."
              hint="허용한 주소의 모든 경로에서 플러그인이 데이터를 읽고 저장·수정·삭제할 수 있어요. 신뢰하는 서비스만 허용해 주세요."
              error={problem}
            />
            <Row kind="actions">
              <Button variant="secondary" size="sm" disabled={!address.trim()} onClick={() => change(address, true)}>이 주소 허용</Button>
            </Row>
          </>
        ) : <Text variant="note">{`'${NETWORK}'을 켜야 ${DEVICE_SERVICES}에 연결할 수 있어요.`}</Text>}
        {origins.length > 0 && (
          <SettingGroup label="허용한 서비스">
            {origins.map((origin) => (
              <SettingRow
                key={origin}
                label={origin}
                help="연결 확인은 이 주소의 기본 경로(/)에 인증 정보 없이 GET 요청을 보내요. 저장·수정·삭제 권한은 확인하지 않아요."
                description={enabled && result?.origin === origin ? result.status === null ? `응답을 받지 못했어요. ${SERVICE_FAILED}` : `응답을 받았어요 (HTTP ${result.status}).` : undefined}
                control={
                  <Row kind="actions">
                    {!localServices.edits(module, file, origin) && (
                      <Button size="sm" variant="secondary" disabled={!enabled} label={`${SERVICE_EDIT} · ${origin}`} onClick={() => change(origin, true)}>{SERVICE_EDIT}</Button>
                    )}
                    <Button size="sm" variant="secondary" label={`연결 확인 · ${origin}`} busy={checking === origin} disabled={!enabled || !!checking} onClick={() => void check(origin)}>연결 확인</Button>
                    <Button size="sm" variant="danger" label={`허용 취소 · ${origin}`} onClick={() => change(origin, false)}>허용 취소</Button>
                  </Row>
                }
              />
            ))}
          </SettingGroup>
        )}
      </Stack>
    </Disclosure>
  );
}
