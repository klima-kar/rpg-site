import fs from "fs"

/** Copies `src` over whatever is at `dest`. */
export async function copyOver(src: string, dest: string) {
  try {
    // WHY: without COPYFILE_EXCL node truncates the file it has just made, and ext4 then writes every copy to disk at once
    await fs.promises.copyFile(src, dest, fs.constants.COPYFILE_EXCL)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err
    await fs.promises.copyFile(src, dest)
  }
}
