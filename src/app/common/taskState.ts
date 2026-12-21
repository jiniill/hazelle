import type { Feature } from '../../model/features';
import type { Overview, TaskRun } from '../../runtime/tasks/overview';
import { describeIllustrateFailure, describeMascotFailure, describeMemoryFailure, describePrereadFailure, describeSpeechFailure, describeStatusFailure, describeTranslateFailure } from './failure';
import { languageLabel } from './languages';
import { taskRuns, type TaskRuns } from './taskRuns';
import { AUTO_MEMORY, AUTO_SPEECH, CONNECT_MAIN, FEATURE_NAMES, IMAGE_MODEL, NOT_USED, SPEECH_MODEL, VOICE, TASK_MODELS } from './words';

// A plugin that holds a task does not use its built-in writer.
export function saidOf(task: TaskRun): TaskRuns | null {
  if ('held' in task.runs) return null;
  switch (task.feature) {
    case 'translate': return taskRuns(task.runs, describeTranslateFailure);
    case 'illustrate': return taskRuns(task.runs, describeIllustrateFailure);
    case 'memory': return taskRuns(task.runs, describeMemoryFailure);
    case 'mascot': return taskRuns(task.runs, describeMascotFailure);
    case 'preread': return taskRuns(task.runs, describePrereadFailure);
    case 'status': return taskRuns(task.runs, describeStatusFailure);
  }
}

// A manual operation has no automatic call to fail. Its editor still explains any missing model.
export function automatic(task: TaskRun) {
  if (!task.on || 'held' in task.runs) return false;
  switch (task.feature) {
    case 'translate': return task.switches.replies || task.switches.input;
    case 'illustrate': return task.auto;
    case 'status': return task.writers.includes('after');
    default: return true;
  }
}

function whyNot(task: TaskRun) {
  const runs = saidOf(task);
  return { writes: runs && 'why' in runs ? runs.why : undefined, draws: task.feature === 'illustrate' && 'kind' in task.draws ? describeIllustrateFailure(task.draws) : undefined };
}

export const QUICK_FEATURES = ['translate', 'memory'] as const;
type Issue = { kind: 'model' | 'prompt' | 'image' | 'memory-block' | 'speech'; why: string; row?: string };
export type TaskState = { label: string; source: Overview['sources'][Feature] | 'plugin'; issue?: Issue };

export function taskState(overview: Overview, feature: Feature): TaskState {
  const task = overview.tasks.find((run) => run.feature === feature);
  const layer = overview.sources[feature];
  const holder = task && 'held' in task.runs ? task.runs.held : null;
  // A memory plugin holds its slot independently of the built-in switch.
  if (!overview.allowed[feature] && !(feature === 'memory' && holder)) return { label: NOT_USED, source: layer };
  if (holder) return { label: holder.tool.manifest.displayName, source: 'plugin' };
  const source: TaskState['source'] = task?.apart || (feature === 'speech' && overview.speech.apart ? 'character' : layer);
  const state = (label: string, issue?: Issue) => ({ label, source, issue });
  if (feature === 'speech') {
    const { auto, runs } = overview.speech;
    if (!auto) return state('직접 재생');
    if ('kind' in runs) return state(runs.kind === 'no-voice' || runs.kind === 'voice-elsewhere' ? `${VOICE} 선택 필요` : `${SPEECH_MODEL} 연결 필요`, { kind: 'speech', why: describeSpeechFailure(runs), row: SPEECH_MODEL });
    return state(AUTO_SPEECH);
  }
  if (feature === 'agents') return state(overview.agents ? `${overview.agents}개 사용` : NOT_USED);
  if (!task) return state(NOT_USED);
  // A chat whose prompt is gone has no block to miss: the missing prompt is said where the prompt is picked.
  if (task.feature === 'memory' && task.on && !task.block && overview.talk.prompt.kind === 'prompt') return state('기억 블록 필요', { kind: 'memory-block', why: '대화 프롬프트에 장기 기억 블록이 없어서 기록을 보내지 않아요.' });
  if (automatic(task)) {
    const { writes, draws } = whyNot(task);
    if (draws) return state(`${IMAGE_MODEL} 연결 필요`, { kind: 'image', why: draws, row: IMAGE_MODEL });
    if (writes) {
      if ('kind' in task.runs && task.runs.kind === 'no-model' && 'kind' in overview.roles.main.runs && overview.roles.main.runs.kind === 'no-model') return state(task.feature === 'memory' ? `모델 연결 후 ${AUTO_MEMORY}` : `${CONNECT_MAIN} 필요`);
      if ('kind' in task.runs && task.runs.kind === 'prompt-missing') return state('프롬프트 선택 필요', { kind: 'prompt', why: writes, row: task.feature === 'memory' ? undefined : `${FEATURE_NAMES[task.feature]} 프롬프트` });
      return state(`${TASK_MODELS[task.feature]} 확인 필요`, { kind: 'model', why: writes, row: TASK_MODELS[task.feature] });
    }
  }
  switch (task.feature) {
    case 'translate': {
      const { replies, input, replyLanguage, inputLanguage } = task.switches;
      if (replies && input) return state('양방향 자동 번역');
      if (replies) return state(`응답 → ${languageLabel(replyLanguage)}`);
      if (input) return state(`내 메시지 → ${languageLabel(inputLanguage)}`);
      return state('직접 번역');
    }
    case 'illustrate': return state(task.auto ? '자동 생성' : '직접 생성');
    case 'memory': return state(task.on ? AUTO_MEMORY : '기록 안 함');
    case 'mascot': return state('응답마다 반응');
    case 'preread': return state('자동 요약');
    case 'status': return state(task.writers.length ? `${FEATURE_NAMES.status} ${task.writers.length}개` : NOT_USED);
  }
}
