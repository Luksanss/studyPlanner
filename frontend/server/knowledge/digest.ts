// Splits the study-rules digest (./rules.ts) into topics for the advisor's get_rules tool.

import { RULES_DIGEST } from './rules.ts'

export interface RulesSection {
  id: string
  title: string
  body: string
}

export interface RulesDigest {
  title: string
  intro: string
  sections: RulesSection[]
}

/** Parses "## Title {#id}" sections. */
export function parseRules(markdown: string): RulesDigest {
  const text = markdown.replace(/\r/g, '').trim()
  const [head, ...parts] = text.split(/^## /m)
  const title = head.match(/^# (.+)$/m)?.[1].trim() ?? 'Pravidla studia'
  const intro = head.replace(/^# .+$/m, '').trim()
  const sections = parts.map(part => {
    const [first, ...rest] = part.split('\n')
    const m = first.match(/^(.*?)\s*\{#([a-z0-9-]+)\}\s*$/)
    return { id: m ? m[2] : first.trim().toLowerCase(), title: (m ? m[1] : first).trim(), body: rest.join('\n').trim() }
  })
  return { title, intro, sections }
}

export const RULES = parseRules(RULES_DIGEST)

/** The topic ids get_rules accepts, with their titles, in digest order. */
export function ruleTopics(rules: RulesDigest = RULES): { id: string; title: string }[] {
  return rules.sections.filter(s => s.id !== 'zdroje').map(s => ({ id: s.id, title: s.title }))
}

/**
 * One topic plus the sources list, or the whole digest when no topic is given. An unknown
 * topic returns null so the tool can tell the model which topics exist.
 */
export function rulesText(topic: string | undefined, rules: RulesDigest = RULES): string | null {
  const render = (s: RulesSection) => `## ${s.title}\n\n${s.body}`
  const sources = rules.sections.find(s => s.id === 'zdroje')
  if (!topic) return [`# ${rules.title}`, rules.intro, ...rules.sections.map(render)].join('\n\n')
  const section = rules.sections.find(s => s.id === topic)
  if (!section) return null
  return [`# ${rules.title}`, rules.intro, render(section), ...(sources && section !== sources ? [render(sources)] : [])].join('\n\n')
}
