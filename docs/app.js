const $ = selector => document.querySelector(selector)
const dialog = $('dialog')
const examples = [
  ['Undo commit', 'undo my last commit but keep the changes', 'Moves HEAD back one commit and keeps changes staged.', 'git reset --soft HEAD~1', 'Commit undone. Changes staged.'],
  ['New branch', 'make a new branch called catnip', 'Creates catnip and switches to it.', 'git switch -c catnip', 'Switched to catnip.'],
  ['Stash changes', 'stash my changes including new files', 'Stashes tracked and untracked changes.', 'git stash push -u', 'Changes stashed.'],
  ['Pull latest', 'pull the latest changes without merging', 'Updates this branch only if it can fast-forward.', 'git pull --ff-only', 'Branch updated.']
]
let current = 0
const result = $('#result')
function pet() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    $('.heart').style.fill = $('.heart').style.fill === 'gold' ? 'hotpink' : 'gold'
    return
  }
  $('#cat').animate([{transform:'translateY(0)'},{transform:'translateY(-13px) rotate(4deg)'},{transform:'translateY(0)'}],350)
  $('.heart').animate([{transform:'translateY(0)'},{transform:'translateY(-13px)',opacity:0}],650)
}
$('#cat').onclick = pet

function show(index) {
  current = index
  const [, request, summary, command] = examples[index]
  $('#request').textContent = request
  $('#summary').textContent = summary
  $('#command').textContent = command
  Array.from($('#examples').children).forEach((button,i) => button.setAttribute('aria-pressed',i === index))
  result.innerHTML = '<b>=^.^=</b> pounce? <button>Yes ↵</button><button>No</button>'
  result.querySelector('button').onclick = () => finish(true)
  result.lastElementChild.onclick = () => finish(false)
}
function finish(yes) {
  result.innerHTML = '<b></b><button>Replay ↻</button>'
  result.firstChild.textContent = yes ? '✓ ' + examples[current][4] : 'Cancelled. Nothing changed.'
  result.lastChild.onclick = () => show(current)
  if (yes) pet()
}
examples.forEach(([label], index) => {
  const button = document.createElement('button')
  const icons = [
    'M9 4 3 10l6 6M3 10h11a6 6 0 0 1 0 12',
    'M6 3v12m3 3c8 0 9-5 9-9M9 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0M21 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    'M3 4h18v5H3zM5 9v11h14V9m-9 4h4',
    'M12 2v14m-6-6 6 6 6-6M4 21h16'
  ]
  button.innerHTML = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[index]}"/></svg>`
  button.append(label)
  button.onclick = () => {
    show(index)
    result.querySelector('button').focus({preventScroll:true})
  }
  $('#examples').append(button)
})
$('#reset').onclick = () => show(current)
document.addEventListener('keydown', event => {
  if (dialog.open || event.repeat || event.metaKey || event.ctrlKey || event.altKey || result.children.length !== 3) return
  if (event.key === 'Enter' && event.target !== document.body) return
  if (['Enter','y','n'].includes(event.key)) finish(event.key !== 'n')
})
show(0)

function method(homebrew) {
  Array.from($('#methods').children).forEach((button,i) => button.setAttribute('aria-pressed', i === homebrew))
  $('#requirements').textContent = homebrew ? 'Requires Git. Homebrew installs Node.js for you.' : 'Requires Git and Node.js 20 or newer.'
  $('pre').textContent = (homebrew
    ? 'brew tap marjansimic/tap\nbrew trust --formula marjansimic/tap/psps\nbrew install marjansimic/tap/psps'
    : 'npm install -g git+https://github.com/marjansimic/psps.git') + '\npsps --setup'
  $('#copy').textContent = 'Copy commands'
}
$('#install').onclick = () => { method(0); dialog.showModal() }
Array.from($('#methods').children).forEach((button,i) => button.onclick = () => method(i))
$('#copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('pre').textContent)
    $('#copy').textContent = 'Copied ✓'
  } catch {
    window.getSelection().selectAllChildren($('pre'))
    $('#copy').textContent = 'Selected — copy manually'
  }
}
