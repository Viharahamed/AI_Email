import http from 'http';
import { app } from '../../index';
import { authService } from '../../services/authService';
import { GmailMailService } from '../../services/gmailMailService';

// Ensure no external Gemini or real Gmail OAuth calls occur in integration test server
delete process.env.GEMINI_API_KEY;

let simulatedConnected = false;

(authService as any).isAuthenticated = (sessionId?: string) => Boolean(sessionId && simulatedConnected);
(authService as any).getOAuth2ClientForSession = () => authService.createOAuth2Client();
(authService as any).getUserProfile = async (sessionId: string) =>
  sessionId && simulatedConnected
    ? { name: 'Integration Tester', email: 'tester@gmail.com' }
    : null;
(authService as any).generateAuthUrl = () =>
  'https://accounts.google.com/o/oauth2/v2/auth?mock_integration=1';
(authService as any).logout = async () => {
  simulatedConnected = false;
};

// Mock GmailMailService methods so toggling simulatedConnected never hits real Gmail APIs
GmailMailService.prototype.getInbox = async () => [
  {
    id: 'gmail-int-1',
    sender: { name: 'Gmail Integration', email: 'sender@gmail.com' },
    recipient: { name: 'Integration Tester', email: 'tester@gmail.com' },
    subject: 'Mocked Gmail Inbox Item',
    snippet: 'Served via mocked GmailMailService',
    body: 'Served via mocked GmailMailService',
    date: new Date().toISOString(),
    isRead: false,
    folder: 'inbox'
  }
];
GmailMailService.prototype.getSent = async () => [];

// Test-only control endpoint attached only in this isolated test server process
app.post('/__test__/auth-mode', (req, res) => {
  simulatedConnected = Boolean(req.body?.connected);
  res.json({ success: true, connected: simulatedConnected });
});

const server = http.createServer(app);
server.listen(0, '127.0.0.1', () => {
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  console.log(`LISTENING_PORT=${port}`);
});

process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
});
