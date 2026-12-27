import fs from "fs"

/** Copies `src` over whatever is at `dest`. */
export async function copyFile(src: string, dest: string) {
  await fs.promises.rm(dest, { force: true })
  // WHY: without COPYFILE_EXCL node truncates the file it has just made, and ext4 then writes every copy to disk at once
  await fs.promises.copyFile(src, dest, fs.constants.COPYFILE_EXCL)
}
