/* gnARly recall check: three questions at the end of each lesson, plus a one-day / one-week recap nudge.
   Runs entirely in the browser. Stores only lesson number, score and a timestamp in localStorage (no accounts, no tracking). */
(function () {
  var Q = {
    1: [
      ['What is a swing\u2019s \u201Cnatural frequency\u201D?', ['The rhythm it prefers; pushing at that moment builds big motion from tiny pushes', 'The fastest it can possibly go', 'How loud it is'], 0],
      ['What does an in-step (autoresonance) drive do?', ['Pushes by the clock, ignoring the motion', 'Pushes in step with the motion, so the rhythm follows the amplitude', 'Turns the drive off'], 1],
      ['A similar walker with legs twice as long takes about how much longer per step?', ['About \u221A2 times longer', 'Exactly 2 times longer', 'The same time'], 0]
    ],
    2: [
      ['Why does a rimless wheel lose speed at each spoke hit?', ['Each ground impact removes some kinetic energy', 'Gravity switches off', 'The wheel gets lighter'], 0],
      ['What gives the energy back on a downhill slope?', ['A battery', 'Gravity doing work as the wheel moves downhill', 'The spokes stretching'], 1],
      ['Fewer spokes means:', ['Bigger steps and bigger losses per hit, so a steeper hill is needed', 'Smaller steps and no losses', 'No effect'], 0]
    ],
    3: [
      ['What does a heel-strike \u201Cphoto\u201D (Poincar\u00E9 map) check?', ['Whether a small push shrinks from step to step', 'The walker\u2019s color', 'The ramp length'], 0],
      ['What happens as the ramp gets steeper?', ['Gait always gets calmer', 'Long/short alternating steps (period doubling), then falling', 'Nothing changes'], 1],
      ['A stable gait is like:', ['A ball rolling back to the bottom of a bowl', 'A ball balanced on a hill top', 'A ball that never moves'], 0]
    ],
    4: [
      ['In running legs, tendons act like:', ['Springs that store energy on landing and return it at push-off', 'Rigid bars', 'Brakes only'], 0],
      ['Dimensionless velocity is speed divided by:', ['\u221A(g \u00D7 hip height)', 'Body mass', 'Step count'], 0],
      ['Why compare animals and robots with dimensionless velocity?', ['It makes sparrow, ostrich and robot comparable regardless of size', 'It makes everything slower', 'It is required by law'], 0]
    ],
    5: [
      ['In the Warmi\u0144ski leg model, the band fixed ABOVE the hip does what?', ['Flicks the leg to one side or the other', 'Acts as a soft stop', 'Does nothing'], 0],
      ['The band fixed BELOW the hip behaves like:', ['A soft stop that pulls harder the further the leg swings', 'A motor', 'A constant weight'], 0],
      ['More throttle (energy added each swing) gives:', ['A bigger, faster, quicker swing, all together', 'A smaller swing', 'No change'], 0]
    ],
    6: [
      ['Which materials suit the printed ResonantRunner?', ['Stiff legs (PLA or PETG) and soft feet (TPU)', 'All soft TPU', 'Metal only'], 0],
      ['What ramp angle do you start on?', ['A gentle 3\u00B0 ramp', 'Vertical', 'Flat, 0\u00B0'], 0],
      ['How do you compare your build to the model?', ['Time 10 steps with a phone and compare', 'Guess by eye', 'You cannot compare'], 0]
    ]
  };
  var n = parseInt(document.body.getAttribute('data-lesson'), 10);
  var qs = Q[n];
  if (!qs) return;
  var KEY = 'gnarly-recall-v1';
  var store = {};
  try { store = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) {}
  var wrap = document.querySelector('.wrap') || document.body;
  var box = document.createElement('section');
  box.className = 'card plain';
  box.setAttribute('aria-label', 'Recall check');
  var h = '<b class="tag">Recall check \u00B7 3 questions</b><br><p class="small">Trying to remember beats re-reading. Answer from memory, then check.</p>';
  qs.forEach(function (q, i) {
    h += '<fieldset style="border:0;padding:0;margin:10px 0"><legend><b>' + (i + 1) + '. ' + q[0] + '</b></legend>';
    q[1].forEach(function (o, j) {
      h += '<label style="display:block;margin:4px 0"><input type="radio" name="rc' + i + '" value="' + j + '"> ' + o + '</label>';
    });
    h += '</fieldset>';
  });
  h += '<button type="button" class="btn" id="rc-go">Check my answers</button> <p id="rc-out" class="small" role="status" aria-live="polite"></p>';
  box.innerHTML = h;
  wrap.appendChild(box);
  document.getElementById('rc-go').addEventListener('click', function () {
    var score = 0, answered = 0;
    qs.forEach(function (q, i) {
      var sel = box.querySelector('input[name=rc' + i + ']:checked');
      if (sel) { answered++; if (parseInt(sel.value, 10) === q[2]) score++; }
    });
    var out = document.getElementById('rc-out');
    if (answered < qs.length) { out.textContent = 'Answer all three first.'; return; }
    out.textContent = 'You got ' + score + ' of ' + qs.length + '. ' + (score === qs.length ? 'Nice. Come back in a week and try again.' : 'Re-read the Plain language box, then try again.');
    store[n] = { score: score, t: Date.now() };
    try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) {}
  });
  // Recap nudge: if this lesson was done 1+ day ago, say so.
  var prev = store[n];
  if (prev && Date.now() - prev.t > 864e5) {
    var days = Math.floor((Date.now() - prev.t) / 864e5);
    var note = document.createElement('p');
    note.className = 'small';
    note.textContent = 'Recap: you last checked this lesson ' + days + ' day' + (days > 1 ? 's' : '') + ' ago and scored ' + prev.score + ' of 3. Try the questions below without scrolling up.';
    wrap.insertBefore(note, box);
  }
})();
