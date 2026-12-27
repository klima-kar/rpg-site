import fs from "fs"
import { execFileSync } from "child_process"
import { Repository } from "@napi-rs/simple-git"
import { QuartzTransformerPlugin } from "../types"
import path from "path"
import { styleText } from "util"

export interface Options {
  priority: ("frontmatter" | "git" | "filesystem")[]
}

const defaultOptions: Options = {
  priority: ["frontmatter", "git", "filesystem"],
}

// YYYY-MM-DD
const iso8601DateOnlyRegex = /^\d{4}-\d{2}-\d{2}$/

function coerceDate(fp: string, d: any): Date {
  // check ISO8601 date-only format
  // we treat this one as local midnight as the normal
  // js date ctor treats YYYY-MM-DD as UTC midnight
  if (typeof d === "string" && iso8601DateOnlyRegex.test(d)) {
    d = `${d}T00:00:00`
  }

  const dt = new Date(d)
  const invalidDate = isNaN(dt.getTime()) || dt.getTime() === 0
  if (invalidDate && d !== undefined) {
    console.log(
      styleText(
        "yellow",
        `\nWarning: found invalid date "${d}" in \`${fp}\`. Supported formats: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date#date_time_string_format`,
      ),
    )
  }

  return invalidDate ? new Date() : dt
}

let gitDates: { buildId: string; byPath: Map<string, number> } | undefined

/** When each file of the repository last changed, by its path in it; merge commits do not count. */
function latestModifiedDates(workdir: string, buildId: string) {
  if (gitDates?.buildId === buildId) return gitDates.byPath

  const byPath = new Map<string, number>()
  gitDates = { buildId, byPath }

  let log: string
  try {
    // WHY: git ignores a repository of another user (a container's mount) unless told it is safe.
    log = execFileSync(
      "git",
      [
        ...["-c", "safe.directory=*", "-c", "log.showSignature=false", "-C", workdir],
        ...["log", "--no-merges", "--no-renames", "--name-only", "-z", "--format=%x01%ct"],
      ],
      { encoding: "utf-8", maxBuffer: Infinity },
    )
  } catch (err) {
    console.log(styleText("yellow", `\nWarning: no page dates from git: ${(err as Error).message}`))
    return byPath
  }
  let committed = 0
  for (const entry of log.split("\0")) {
    if (entry.startsWith("\x01")) {
      committed = Number(entry.slice(1)) * 1000
    } else {
      const file = entry.replace(/^\n/, "")
      if (!byPath.has(file)) byPath.set(file, committed)
    }
  }
  return byPath
}

type MaybeDate = undefined | string | number
export const CreatedModifiedDate: QuartzTransformerPlugin<Partial<Options>> = (userOpts) => {
  const opts = { ...defaultOptions, ...userOpts }
  return {
    name: "CreatedModifiedDate",
    markdownPlugins(ctx) {
      return [
        () => {
          let repo: Repository | undefined
          let repositoryWorkdir: string
          let latestModified: Map<string, number> | undefined
          if (opts.priority.includes("git")) {
            try {
              repo = Repository.discover(ctx.argv.directory)
              repositoryWorkdir = repo.workdir() ?? ctx.argv.directory
            } catch (e) {
              console.log(
                styleText(
                  "yellow",
                  `\nWarning: couldn't find git repository for ${ctx.argv.directory}`,
                ),
              )
            }
          }
          if (repo) {
            latestModified = latestModifiedDates(repositoryWorkdir!, ctx.buildId)
          }

          return async (_tree, file) => {
            let created: MaybeDate = undefined
            let modified: MaybeDate = undefined
            let published: MaybeDate = undefined

            const fp = file.data.relativePath!
            const fullFp = file.data.filePath!
            for (const source of opts.priority) {
              if (source === "filesystem") {
                const st = await fs.promises.stat(fullFp)
                created ||= st.birthtimeMs
                modified ||= st.mtimeMs
              } else if (source === "frontmatter" && file.data.frontmatter) {
                created ||= file.data.frontmatter.created as MaybeDate
                modified ||= file.data.frontmatter.modified as MaybeDate
                published ||= file.data.frontmatter.published as MaybeDate
              } else if (source === "git" && latestModified && !modified) {
                modified = latestModified.get(path.relative(repositoryWorkdir, fullFp))
                if (!modified) {
                  console.log(
                    styleText(
                      "yellow",
                      `\nWarning: ${file.data.filePath!} isn't yet tracked by git, dates will be inaccurate`,
                    ),
                  )
                }
              }
            }

            file.data.dates = {
              created: coerceDate(fp, created),
              modified: coerceDate(fp, modified),
              published: coerceDate(fp, published),
            }
          }
        },
      ]
    },
  }
}

declare module "vfile" {
  interface DataMap {
    dates: {
      created: Date
      modified: Date
      published: Date
    }
  }
}
