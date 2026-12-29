import type { Lang } from '../i18n/strings';
import { importMusicXml } from '../score/musicxml';
import source from '../score/fixtures/entries.musicxml?raw';
import { timeline } from '../score/timeline';

export const demoScore = importMusicXml(new TextEncoder().encode(source));
export const track = timeline(demoScore);
export const roomCode = 'KT4028';

export const labels = {
  ru: {
    preview: 'Демо · участники и показания смоделированы',
    party: 'Группа',
    create: 'Создать комнату',
    join: 'Войти',
    invite: 'Приглашение',
    name: 'Ваше имя',
    code: 'Код комнаты',
    wrong: 'Введите код демокомнаты',
    host: 'Ведущий',
    guest: 'Участник',
    view: 'Вид от лица',
    you: 'Вы',
    ready: 'Готов',
    waiting: 'Ожидание',
    silence: 'Тишина',
    uncertain: 'Неточная оценка',
    lost: 'Нет связи',
    off: 'Микрофон выключен',
    remove: 'Исключить',
    conduct: 'Только дирижировать',
    leave: 'Выйти',
    end: 'Завершить комнату',
    disconnect: 'Прервать связь',
    reconnect: 'Подключиться снова',
    managed: 'Режим и воспроизведение меняет ведущий',
    choose: 'Выберите партитуру',
    control: 'Участники',
    close: 'К репетиции',
    report: 'Последняя попытка',
    share: 'Открыть приглашение',
  },
  en: {
    preview: 'Preview · simulated participants and readings',
    party: 'Party',
    create: 'Create room',
    join: 'Join',
    invite: 'Invitation',
    name: 'Display name',
    code: 'Room code',
    wrong: 'Enter the demo room code',
    host: 'Host',
    guest: 'Guest',
    view: 'View as',
    you: 'You',
    ready: 'Ready',
    waiting: 'Waiting',
    silence: 'Silence',
    uncertain: 'Uncertain',
    lost: 'Disconnected',
    off: 'Mic off',
    remove: 'Remove',
    conduct: 'Conduct only',
    leave: 'Leave',
    end: 'End room',
    disconnect: 'Disconnect',
    reconnect: 'Reconnect',
    managed: 'The host controls the mode and playback',
    choose: 'Choose a score',
    control: 'Participants',
    close: 'Return to rehearsal',
    report: 'Last attempt',
    share: 'Open invitation',
  },
} satisfies Record<Lang, Record<string, string>>;

export type Member = {
  id: number;
  name: string;
  input: 'voiced' | 'off' | 'silence' | 'uncertain' | 'lost';
  part: string;
  ready: boolean;
  cents: number;
  midi: number;
};

export function participants(name: string, host: boolean): Member[] {
  return [
    {
      id: 0,
      name: host ? name : 'Mira',
      input: 'voiced',
      part: 'P1',
      ready: true,
      cents: 3,
      midi: 69,
    },
    {
      id: 1,
      name: host ? 'Alex' : name,
      input: 'voiced',
      part: 'P1',
      ready: true,
      cents: -14,
      midi: 69,
    },
    { id: 2, name: 'Nina', input: 'uncertain', part: 'P2', ready: false, cents: 7, midi: 62 },
    { id: 3, name: 'Theo', input: 'silence', part: 'P2', ready: false, cents: -4, midi: 55 },
  ];
}
