import { Router } from 'express';
import { redactText } from '@ultracat/korea-broker-api/util';
import { buildPhoneFileTabs } from '../google/sheetsSync';
import { PHONE_FILE_EXTENSION, phoneFilePassphraseProblem, sealPhoneFile } from '../phoneFile';

export const phoneFileRouter = Router();

// 휴대폰용 파일 내보내기 — Google 없이 PC 데이터를 폰으로 옮긴다(src/phoneFile.ts). 휴대폰용 시트와 같은 내용을 암호로 잠근 파일 하나로 돌려준다.
// 암호는 body로만 받고(URL·로그에 남지 않게) 저장하지 않는다. 암호 없는(평문) 내보내기는 없다 — 파일에 보유·계좌번호가 들어 있다.
// 저장은 렌더러의 내려받기(<a download>)가 하고, 저장 위치는 Electron의 저장 대화상자가 묻는다(백업 zip과 같은 길 — preload·IPC 없음).
phoneFileRouter.post('/', async (req, res) => {
  const passphrase: unknown = req.body?.passphrase;
  if (typeof passphrase !== 'string') return res.status(400).json({ error: 'passphrase(문자열)가 필요합니다.' });
  const problem = phoneFilePassphraseProblem(passphrase);
  if (problem) return res.status(400).json({ error: problem });
  try {
    const { tabs, exportedAt } = await buildPhoneFileTabs();
    const text = await sealPhoneFile({ tabs }, passphrase);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="mystock-phone.${PHONE_FILE_EXTENSION}"`);
    res.setHeader('X-Phone-File-Exported-At', exportedAt);
    res.send(Buffer.from(text, 'utf-8'));
  } catch (err) {
    res.status(500).json({ error: redactText(`휴대폰용 파일을 만들지 못했습니다: ${err instanceof Error ? err.message : '알 수 없는 오류'}`) });
  }
});
