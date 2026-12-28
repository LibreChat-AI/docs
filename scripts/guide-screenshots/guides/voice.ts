/**
 * Voice: the microphone in the composer, a recording, its transcription and
 * the text it leaves, the messages for a blocked microphone and a silent
 * recording, reading a reply aloud, and the Speech tab with either engine.
 *
 * Uses the `chatting` server and model stand-in with a `speech` block in
 * `librechat.yaml` that points at the speech stand-in below (see the README).
 * Chromium plays a generated WAV file as the microphone. It reads the file each
 * time a recording starts, so the guide swaps sound for silence by rewriting it.
 */
import { rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { Locator, Page } from 'playwright'
import { DEMO_USER, mongosh } from '../lib'
import type { ScriptedReply } from '../lib'
import type { GuideContext } from './types'
import {
  SEED_SCRIPT,
  blurActive,
  openSettings,
  selectTab,
  settingsContentHeight,
  settingsPanel,
} from './account'
import { signUp, waitForReply } from './chatting'

const TALL = { width: 1280, height: 1400 }
const DESKTOP = { width: 1280, height: 800 }

const TRANSCRIPT = 'Suggest three easy dinners I can cook in under thirty minutes.'

const REPLIES: ScriptedReply[] = [
  {
    match: /easy dinners/i,
    title: 'Quick dinner ideas',
    answers: [
      'Here are three dinners that are ready in under thirty minutes:\n\n1. **Lemon garlic pasta:** toss spaghetti with olive oil, garlic, lemon and parmesan.\n2. **Vegetable stir-fry:** cook peppers, broccoli and tofu in soy sauce, and serve over rice.\n3. **Black bean tacos:** warm the beans with cumin, then top with avocado and salsa.\n\nWould you like a shopping list for one of them?',
    ],
  },
]

// ---------------------------------------------------------------------------
// Microphone
// ---------------------------------------------------------------------------

const MICROPHONE_FILE = resolve(tmpdir(), 'guide-shots-microphone.wav')

/** Launch flags that make Chromium record `MICROPHONE_FILE` instead of a real device. */
export const VOICE_BROWSER_ARGS = [
  '--use-fake-device-for-media-stream',
  `--use-file-for-fake-audio-capture=${MICROPHONE_FILE}`,
  '--autoplay-policy=no-user-gesture-required',
]

/** Writes ten seconds of 16-bit mono audio: syllable-like bursts of a low voice, or silence. */
function setMicrophone(sound: 'voice' | 'silence'): void {
  const rate = 48_000
  const samples = Buffer.alloc(rate * 10 * 2)
  if (sound === 'voice') {
    for (let i = 0; i < rate * 10; i++) {
      const time = i / rate
      const syllable = Math.max(0, Math.sin(2 * Math.PI * 3.3 * time)) ** 0.7
      const phrase = 0.55 + 0.45 * Math.sin(2 * Math.PI * 0.41 * time + 1)
      let wave = 0
      for (let harmonic = 1; harmonic <= 14; harmonic++) {
        wave += Math.sin(2 * Math.PI * 140 * harmonic * time) / harmonic
      }
      samples.writeInt16LE(Math.round(9_000 * syllable * phrase * wave * 0.5), i * 2)
    }
  }
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + samples.length, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(rate, 24)
  header.writeUInt32LE(rate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(samples.length, 40)
  writeFileSync(MICROPHONE_FILE, Buffer.concat([header, samples]))
}

// ---------------------------------------------------------------------------
// Speech stand-in: OpenAI-compatible transcription and speech endpoints
// ---------------------------------------------------------------------------

/** Thirty seconds of silent MP3: empty 32 kbps frames of 26 ms each. */
function silentMp3(): Buffer {
  const frame = Buffer.alloc(104)
  frame.set([0xff, 0xfb, 0x10, 0xc4])
  return Buffer.concat(Array.from({ length: 1150 }, () => frame))
}

class SpeechStandIn {
  private server: Server | undefined
  /** Uploaded recordings, to prove that a silent one never arrives. */
  transcriptions = 0
  /** Long enough to shoot the transcribing state in both themes. */
  delayMs = 0

  async start(port: number): Promise<void> {
    this.server = createServer((req, res) => {
      req.resume()
      req.on('end', () => {
        if (req.url?.endsWith('/audio/transcriptions')) {
          this.transcriptions++
          setTimeout(() => {
            res.writeHead(200, { 'content-type': 'application/json' })
            res.end(JSON.stringify({ text: TRANSCRIPT }))
          }, this.delayMs)
          return
        }
        if (req.url?.endsWith('/audio/speech')) {
          res.writeHead(200, { 'content-type': 'audio/mpeg' })
          res.end(silentMp3())
          return
        }
        res.writeHead(404).end()
      })
    })
    await new Promise<void>((done, fail) => {
      this.server!.once('error', fail)
      this.server!.listen(port, '127.0.0.1', done)
    })
  }

  async stop(): Promise<void> {
    this.server?.closeAllConnections()
    await new Promise<void>((done) => (this.server ? this.server.close(() => done()) : done()))
  }
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

async function settle(page: Page, ms = 500): Promise<void> {
  await blurActive(page)
  await page.mouse.move(1, 1)
  await page.waitForTimeout(ms)
}

async function closeSettings(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Close settings' }).click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
}

const openOption = (page: Page, name: string): Locator =>
  page.getByRole('option', { name, exact: true }).filter({ visible: true })

/** Selects from the open dropdown and waits until its list is gone. */
async function pick(page: Page, option: string): Promise<void> {
  await openOption(page, option).click()
  await page.waitForFunction(() => {
    const lists = [...document.querySelectorAll('[role="listbox"]')]
    return lists.every((list) => !(list as HTMLElement).checkVisibility())
  })
}

async function choose(page: Page, testId: string, option: string): Promise<void> {
  await page.getByTestId(testId).click()
  await pick(page, option)
}

const section = (page: Page, heading: string): Locator =>
  settingsPanel(page)
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: heading, exact: true }) })

export default async function voice({ page, baseURL, mongoURI, shoot, startModel }: GuideContext) {
  const speech = new SpeechStandIn()
  await speech.start(Number(process.env.GUIDE_SPEECH_PORT?.trim() || '4012'))
  try {
    setMicrophone('voice')
    await startModel(REPLIES)
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'reset' })
    await signUp(page, baseURL)
    mongosh(mongoURI, SEED_SCRIPT, { GUIDE_EMAIL: DEMO_USER.email, ACTION: 'seed', ROLE: 'USER' })
    await page.goto(`${baseURL}/c/new`)
    await page.getByTestId('text-input').waitFor({ timeout: 30_000 })
    await page.waitForTimeout(1500)

    const form = page.locator('form').filter({ has: page.getByTestId('text-input') })
    const microphone = form.getByRole('button', { name: 'Use microphone', exact: true })
    const stop = form.getByRole('button', { name: 'Stop', exact: true })

    if (process.env.GUIDE_STEPS?.trim() === 'microphone-blocked') {
      await page.context().clearPermissions()
      await microphone.click()
      await page.getByText('Microphone is not available', { exact: true }).first().waitFor()
      await page.waitForTimeout(400)
      await shoot('microphone-blocked-notice')
      return
    }

    if (process.env.GUIDE_STEPS?.trim() === 'no-speech') {
      await page.context().grantPermissions(['microphone'], { origin: new URL(baseURL).origin })
      await openSettings(page, 'Speech')
      await choose(page, 'EngineSTTDropdown', 'External')
      await page.locator('#AutoTranscribeAudio').click()
      await closeSettings(page)
      await page.getByTestId('text-input').fill(TRANSCRIPT)
      await form.getByRole('button', { name: 'Send message', exact: true }).click()
      await waitForReply(page)
      await page.waitForTimeout(1000)
      setMicrophone('silence')
      const uploaded = speech.transcriptions
      await microphone.click()
      await page
        .getByText('No speech was detected, so nothing was transcribed.', { exact: true })
        .first()
        .waitFor({ timeout: 30_000 })
      await page.mouse.move(1, 1)
      await page.waitForTimeout(400)
      await shoot('no-speech')
      if (speech.transcriptions !== uploaded) {
        throw new Error('The silent recording was sent for transcription')
      }
      return
    }

    // --- The microphone in the composer -------------------------------------
    await microphone.hover()
    await page.waitForTimeout(700)
    await shoot('composer-microphone')

    // --- Speech tab with the browser engine, then with the external one ------
    await page.setViewportSize(TALL)
    await openSettings(page, 'Speech')
    await settle(page)
    await shoot('speech-tab-browser', {
      clip: settingsPanel(page),
      padding: 0,
      maxHeight: await settingsContentHeight(page),
    })

    await page.getByTestId('EngineSTTDropdown').click()
    await openOption(page, 'External').hover()
    await page.waitForTimeout(400)
    await shoot('choose-engine', {
      clip: [section(page, 'Speech to text'), page.getByRole('listbox').filter({ visible: true })],
      padding: 16,
    })
    await pick(page, 'External')
    await choose(page, 'EngineTTSDropdown', 'External')
    await page.locator('#AutoTranscribeAudio').click()
    await page.getByTestId('autoSendTextToggle').click()
    await choose(page, 'LanguageSTTDropdown', 'English (US)')
    await page.getByTestId('AutomaticPlayback').click()
    await page.getByTestId('handsFreeConversation').click()
    await settle(page)
    await shoot('speech-tab-external', {
      clip: settingsPanel(page),
      padding: 0,
      maxHeight: await settingsContentHeight(page),
    })

    // Back off, so the later steps record and read aloud by hand.
    await page.getByTestId('handsFreeConversation').click()
    await page.getByTestId('AutomaticPlayback').click()

    // --- Decibel sensitivity, typed into its number field --------------------
    const sensitivity = page.getByRole('spinbutton', { name: 'Decibel sensitivity' })
    await sensitivity.selectText()
    await sensitivity.pressSequentially('-60')
    await sensitivity.blur()
    await settle(page)
    const sensitivityRow = settingsPanel(page)
      .locator('[data-settings-row]')
      .filter({ hasText: 'Decibel sensitivity' })
    await shoot('decibel-sensitivity', { clip: sensitivityRow, padding: 0 })
    await page.getByRole('slider', { name: 'Decibel sensitivity' }).dblclick()

    // --- Voices ---------------------------------------------------------------
    await page.getByTestId('ExternalVoiceDropdown').click()
    await openOption(page, 'nova').hover()
    await page.waitForTimeout(400)
    await shoot('choose-voice', {
      clip: [section(page, 'Text to speech'), page.getByRole('listbox').filter({ visible: true })],
      padding: 16,
    })
    await pick(page, 'nova')

    // Manual stop and send for the recording steps.
    await page.locator('#AutoTranscribeAudio').click()
    await page.getByTestId('autoSendTextToggle').click()
    await page.waitForTimeout(300)
    await closeSettings(page)
    await page.setViewportSize(DESKTOP)
    await settle(page)

    // --- A blocked microphone -------------------------------------------------
    await page.context().clearPermissions()
    await microphone.click()
    await page.getByText('Microphone is not available', { exact: true }).first().waitFor()
    await page.waitForTimeout(400)
    await shoot('microphone-blocked')
    await page.waitForTimeout(6000)

    // --- Recording, transcribing, and the text in the message box -------------
    await page.context().grantPermissions(['microphone'], { origin: new URL(baseURL).origin })
    speech.delayMs = 7000
    await microphone.click()
    await stop.waitFor()
    await page.mouse.move(1, 1)
    await page.waitForTimeout(3500)
    await shoot('recording')
    await stop.click()
    await form.getByText('Transcribing...', { exact: true }).first().waitFor()
    await page.mouse.move(1, 1)
    await page.waitForTimeout(500)
    await shoot('transcribing', { clip: form, padding: 24 })
    await page.waitForFunction(
      (text) =>
        document.querySelector<HTMLTextAreaElement>('[data-testid="text-input"]')?.value === text,
      TRANSCRIPT,
      { timeout: 20_000 },
    )
    await settle(page)
    await shoot('transcript', { clip: form, padding: 24 })
    speech.delayMs = 0

    // --- Reading the reply aloud ----------------------------------------------
    await form.getByRole('button', { name: 'Send message', exact: true }).click()
    await waitForReply(page)
    await page.waitForTimeout(1500)
    const readAloud = page.getByTestId('read-aloud-button')
    await readAloud.hover()
    await page.waitForTimeout(700)
    await shoot('read-aloud')
    await readAloud.click()
    await page.getByRole('button', { name: 'Stop', exact: true }).first().waitFor()
    await page.waitForTimeout(1200)
    await shoot('read-aloud-stop')
    await readAloud.click()

    // --- A silent recording with automatic transcription ----------------------
    setMicrophone('silence')
    await openSettings(page, 'Speech')
    await selectTab(page, 'Speech')
    await page.locator('#AutoTranscribeAudio').click()
    await closeSettings(page)
    const uploaded = speech.transcriptions
    await microphone.click()
    // The microphone waits 15 seconds for the first words before it gives up.
    await page
      .getByText('No speech was detected, so nothing was transcribed.', { exact: true })
      .first()
      .waitFor({ timeout: 30_000 })
    await page.mouse.move(1, 1)
    await page.waitForTimeout(400)
    await shoot('no-speech')
    if (speech.transcriptions !== uploaded) {
      throw new Error('The silent recording was sent for transcription')
    }
  } finally {
    await speech.stop()
    rmSync(MICROPHONE_FILE, { force: true })
  }
}
