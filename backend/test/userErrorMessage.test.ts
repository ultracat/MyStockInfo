import './setup';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BrokerCredentialsMissingError } from '@ultracat/korea-broker-api';
import { userErrorMessage } from '../src/userErrorMessage';

test('userErrorMessage: 자격증명 없음은 패키지 분리 전과 같은 화면 문구로(설정 화면 안내)', () => {
  const cases: [BrokerCredentialsMissingError, string][] = [
    [new BrokerCredentialsMissingError('toss', '토스증권', 'Client ID/Secret'), '토스증권 API 키가 설정되지 않았습니다. 설정 화면에서 Client ID/Secret을 입력해주세요.'],
    [new BrokerCredentialsMissingError('kis', '한국투자증권', '앱키/앱시크릿/계좌번호'), '한국투자증권 API 키가 설정되지 않았습니다. 설정 화면에서 앱키/앱시크릿/계좌번호를 입력해주세요.'],
    [new BrokerCredentialsMissingError('nh', 'NH투자증권(나무)', '앱키/앱시크릿'), 'NH투자증권(나무) API 키가 설정되지 않았습니다. 설정 화면에서 앱키/앱시크릿을 입력해주세요.'],
    [new BrokerCredentialsMissingError('kiwoom', '키움증권', '앱키/시크릿키'), '키움증권 API 키가 설정되지 않았습니다. 설정 화면에서 앱키/시크릿키를 입력해주세요.'],
    [new BrokerCredentialsMissingError('ls', 'LS증권', '앱키/시크릿키'), 'LS증권 API 키가 설정되지 않았습니다. 설정 화면에서 앱키/시크릿키를 입력해주세요.'],
    [new BrokerCredentialsMissingError('kb', 'KB증권', 'appKey/appSecret'), 'KB증권 API 키가 설정되지 않았습니다. 설정 화면에서 appKey/appSecret을 입력해주세요.'],
  ];
  for (const [err, expected] of cases) assert.equal(userErrorMessage(err), expected);
});

test('userErrorMessage: 그 밖의 오류는 메시지 그대로, Error가 아니면 기본 문구', () => {
  assert.equal(userErrorMessage(new Error('다른 오류')), '다른 오류');
  assert.equal(userErrorMessage('x'), '알 수 없는 서버 오류가 발생했습니다.');
});
