import http from "node:http"
import { AddressInfo } from "node:net"
import { setTimeout as sleep } from "node:timers/promises"

type Answer = (res: http.ServerResponse) => unknown

/** Test helper: a real HTTP server that gives each path its answers in turn, then repeats the last one. */
export async function startServer(answers: Record<string, Answer[]>) {
  const requested: string[] = []
  const server = http.createServer((req, res) => {
    requested.push(req.url!)
    const left = answers[req.url!]
    void (left.length > 1 ? left.shift()! : left[0])(res)
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const stop = () => {
    server.closeAllConnections()
    server.close()
  }
  return { origin, requested, stop }
}

export const reply =
  (status: number, type: string, body = "", headers = {}): Answer =>
  (res) =>
    res.writeHead(status, { "content-type": type, ...headers }).end(body)

export const neverAnswer: Answer = () => {}

export const dropConnection: Answer = (res) => res.destroy()

export const stopHalfway =
  (type: string, body: string): Answer =>
  (res) =>
    res.writeHead(200, { "content-type": type }).write(body.slice(0, body.length / 2))

export const arriveSlowly =
  (type: string, body: string, chunkMs: number): Answer =>
  async (res) => {
    res.writeHead(200, { "content-type": type })
    for (const character of body) {
      res.write(character)
      await sleep(chunkMs)
    }
    res.end()
  }
