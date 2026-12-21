import { ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { EmailService } from './email.service';

jest.mock('nodemailer');

const sendMail = jest.fn().mockResolvedValue(undefined);

function makeService(env: Record<string, string | undefined>): EmailService {
  const config = {
    get: (key: string) => env[key],
    getOrThrow: (key: string) => {
      const value = env[key];
      if (value === undefined) throw new Error(`missing ${key}`);
      return value;
    },
  } as unknown as ConfigService;
  const service = new EmailService(config);
  service.onModuleInit();
  return service;
}

const ENABLED_ENV = {
  SERVER_URL: 'http://localhost:8000',
  APP_URL: 'http://localhost:5173/',
  GMAIL_USER: 'sender@example.com',
  GMAIL_APP_PASSWORD: 'app-password',
};

describe('EmailService.sendRegistrationRevokedEmail', () => {
  beforeEach(() => {
    sendMail.mockClear();
    (nodemailer.createTransport as jest.Mock).mockReturnValue({ sendMail });
  });

  it('throws ServiceUnavailable and sends nothing when email is not configured', async () => {
    const service = makeService({ SERVER_URL: 'http://localhost:8000' });
    await expect(
      service.sendRegistrationRevokedEmail('juan@example.com', 'Juan', 'Summit', 'summit'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('sends a plain-text and HTML notice that links to the event page', async () => {
    const service = makeService(ENABLED_ENV);
    await service.sendRegistrationRevokedEmail(
      'juan@example.com', 'Juan dela Cruz', 'DEVCON Summit', 'devcon-summit',
    );

    expect(sendMail).toHaveBeenCalledTimes(1);
    const mail = sendMail.mock.calls[0][0] as { to: string; subject: string; text: string; html: string };
    expect(mail.to).toBe('juan@example.com');
    expect(mail.subject).toBe('Update on your registration for DEVCON Summit');
    // Trailing slash on APP_URL is trimmed, so the link has no double slash.
    expect(mail.text).toContain('http://localhost:5173/events/devcon-summit');
    expect(mail.html).toContain('href="http://localhost:5173/events/devcon-summit"');
    expect(mail.text).toContain('back to pending');
  });

  it('escapes member and event names in the HTML', async () => {
    const service = makeService(ENABLED_ENV);
    await service.sendRegistrationRevokedEmail(
      'juan@example.com', '<b>Juan</b>', 'Talk & "Tips"', 'talk',
    );
    const { html } = sendMail.mock.calls[0][0] as { html: string };
    expect(html).toContain('&lt;b&gt;Juan&lt;/b&gt;');
    expect(html).toContain('Talk &amp; &quot;Tips&quot;');
    expect(html).not.toContain('<b>Juan</b>');
  });

  it('leaves out the event button when the event has no slug', async () => {
    const service = makeService(ENABLED_ENV);
    await service.sendRegistrationRevokedEmail('juan@example.com', 'Juan', 'Summit', null);
    const { text, html } = sendMail.mock.calls[0][0] as { text: string; html: string };
    expect(text).not.toContain('/events/');
    expect(html).not.toContain('View Event');
  });
});
