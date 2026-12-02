import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { slugifyWithCounter } from '@sindresorhus/slugify'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const docsDir = path.join(__dirname, '../src/app/docs/zh-CN')
const outputFile = path.join(__dirname, '../src/lib/search-data.json')
const sitemapFile = path.join(__dirname, '../public/sitemap.xml')
const siteBaseUrl = process.env.SITE_URL || 'https://docs.cloubic.com'

function stripCodeBlocks(content) {
  return content.replace(/```[\s\S]*?```/g, '')
}

function extractTextFromMdx(content) {
  // Remove export / import statements
  content = content.replace(/export\s+const\s+metadata\s*=\s*\{[\s\S]*?\}/g, '')
  content = content.replace(/import\s+.*?from\s+['"].*?['"]/g, '')

  // Remove code blocks before inline cleanup
  content = stripCodeBlocks(content)

  // Remove HTML comments & frontmatter
  content = content.replace(/<!--[\s\S]*?-->/g, '')
  content = content.replace(/^---[\s\S]*?---/g, '')

  // Remove MDX annotations like {{ className: 'lead' }}
  content = content.replace(/\{\{[\s\S]*?\}\}/g, '')

  // Remove markdown images BEFORE markdown links
  content = content.replace(/!\[([^\]]*)\]\([^)]+\)/g, '')

  // Remove markdown links but keep link text
  content = content.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')

  // Remove all JSX/HTML tags (handles nested tags cleanly)
  content = content.replace(/<\/?[A-Za-z][^>]*>/g, ' ')

  // Remove horizontal rules and markdown formatting (preserve underscores inside identifiers!)
  content = content.replace(/^\s*[-*_]{3,}\s*$/gm, '')
  content = content.replace(/[*~`#]+/g, '')
  content = content.replace(/(^|\s)_+|_+(\s|$)/g, '$1$2')

  // Collapse whitespace
  content = content.replace(/\s+/g, ' ').trim()

  return content
}

function extractTitle(content) {
  const metadataMatch = content.match(
    /export\s+const\s+metadata\s*=\s*\{[\s\S]*?title:\s*['"]([^'"]+)['"]/,
  )
  if (metadataMatch) {
    return metadataMatch[1]
  }

  const h1Match = content.match(/^#\s+(.+)$/m)
  if (h1Match) {
    return h1Match[1].replace(/\{\{[\s\S]*?\}\}/g, '').trim()
  }

  return ''
}

function cleanHeadingTitle(raw) {
  return raw
    .replace(/\{\{[\s\S]*?\}\}/g, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*~]+/g, '')
    .trim()
}

function extractSections(content) {
  const stripped = stripCodeBlocks(content)
  const slugify = slugifyWithCounter()
  const h2Regex = /^##\s+(.+)$/gm
  const matches = []
  let match

  while ((match = h2Regex.exec(stripped)) !== null) {
    matches.push({
      rawTitle: match[1],
      index: match.index,
      endOfLine: match.index + match[0].length,
    })
  }

  return matches.map((item, idx) => {
    const title = cleanHeadingTitle(item.rawTitle)
    const nextStart =
      idx + 1 < matches.length ? matches[idx + 1].index : stripped.length
    const sectionBody = stripped.slice(item.endOfLine, nextStart)
    return {
      title,
      anchor: slugify(title),
      content: extractTextFromMdx(sectionBody).slice(0, 1200),
    }
  })
}

function getUrlFromPath(filePath) {
  const relativePath = path.relative(docsDir, filePath)
  const urlPath = relativePath
    .replace(/page\.mdx$/, '')
    .replace(/\\/g, '/')
    .replace(/\/$/, '')

  if (urlPath === '') {
    return '/docs/zh-CN'
  }
  return `/docs/zh-CN/${urlPath}`
}

function walkDir(dir, results = []) {
  const files = fs.readdirSync(dir).sort()

  for (const file of files) {
    const filePath = path.join(dir, file)
    const stat = fs.statSync(filePath)

    if (stat.isDirectory()) {
      if (file.startsWith('.')) continue
      walkDir(filePath, results)
    } else if (file === 'page.mdx') {
      results.push(filePath)
    }
  }

  return results
}

function generateSitemap(urls) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ]

  for (const url of urls) {
    const priority = url === '/docs/zh-CN' ? '1.0' : '0.8'
    lines.push('  <url>')
    lines.push(`    <loc>${siteBaseUrl}${url}</loc>`)
    lines.push('    <changefreq>weekly</changefreq>')
    lines.push(`    <priority>${priority}</priority>`)
    lines.push('  </url>')
  }

  lines.push('</urlset>')
  lines.push('')
  fs.writeFileSync(sitemapFile, lines.join('\n'), 'utf-8')
}

function generateSearchIndex() {
  const mdxFiles = walkDir(docsDir)
  const searchData = []
  const urls = []

  for (const filePath of mdxFiles) {
    const content = fs.readFileSync(filePath, 'utf-8')
    const url = getUrlFromPath(filePath)
    urls.push(url)
    const title = extractTitle(content)
    const textContent = extractTextFromMdx(content)
    const sections = extractSections(content)

    searchData.push({
      url,
      title: title || url.split('/').pop() || 'Untitled',
      pageTitle: title || url.split('/').pop() || 'Untitled',
      content: textContent.slice(0, 4000),
    })

    for (const section of sections) {
      searchData.push({
        url: section.anchor ? `${url}#${section.anchor}` : url,
        title: section.title,
        pageTitle: title || url.split('/').pop() || 'Untitled',
        content: section.content || textContent.slice(0, 500),
        section: section.title,
      })
    }
  }

  fs.writeFileSync(outputFile, JSON.stringify(searchData, null, 2), 'utf-8')
  generateSitemap(urls)
  console.log(
    `Generated search index (${searchData.length} entries) and sitemap (${urls.length} URLs)`,
  )
}

generateSearchIndex()
