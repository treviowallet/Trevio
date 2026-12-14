import { createServer } from "node:tls";
import { readFile, writeFile } from "node:fs/promises";

// A loopback-only SMTP receiver. It never forwards messages to real recipients.
// The client must trust the generated certificate through NODE_EXTRA_CA_CERTS.
export async function captureSmtp() {
  const sockets = new Set();
  const messages = [];
  const server = createServer(
    {
      key: await readFile(".secrets/e2e-smtp-key.pem"),
      cert: await readFile(".secrets/e2e-smtp-cert.pem"),
      minVersion: "TLSv1.2",
    },
    (socket) => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
      socket.on("error", () => {});
      socket.setTimeout(15000, () => socket.destroy());
      socket.setEncoding("utf8");
      socket.write("220 localhost Trevio validation SMTP\r\n");
      let input = "";
      let content = null;
      let queue = Promise.resolve();
      socket.on("data", (chunk) => {
        input += chunk;
        if (input.length > 1024 * 1024) return socket.destroy();
        let end;
        while ((end = input.indexOf("\r\n")) >= 0) {
          const line = input.slice(0, end);
          input = input.slice(end + 2);
          queue = queue
            .then(async () => {
              if (content !== null) {
                if (line !== ".") {
                  content += line.replace(/^\.\./, ".") + "\r\n";
                  return;
                }
                const file = `.secrets/e2e-invitation-${messages.length}.eml`;
                await writeFile(file, content, { mode: 0o600, flush: true });
                messages.push(content);
                content = null;
                socket.write("250 captured locally\r\n");
              } else if (/^EHLO /i.test(line)) {
                socket.write("250-localhost\r\n250 SIZE 1048576\r\n");
              } else if (/^(HELO |MAIL FROM:|RCPT TO:|RSET|NOOP)/i.test(line)) {
                socket.write("250 OK\r\n");
              } else if (/^DATA$/i.test(line)) {
                content = "";
                socket.write("354 End with a single dot\r\n");
              } else if (/^QUIT$/i.test(line)) {
                socket.end("221 Bye\r\n");
              } else socket.write("502 Unsupported command\r\n");
            })
            .catch(() => socket.destroy());
        }
      });
    },
  );
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(465, "127.0.0.1", resolve);
  });
  return {
    messages,
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

export function invitationFromMessage(message) {
  const normalized = message
    .replace(/=\r\n/g, "")
    .replace(/=([0-9A-F]{2})/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
  const match = /#token=([A-Za-z0-9_-]{43})/.exec(normalized);
  if (!match) throw new Error("SMTP_CAPTURE_TOKEN_MISSING");
  return match[1];
}
