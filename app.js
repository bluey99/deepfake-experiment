// ============================================
// FIREBASE CONFIGURATION
// ============================================

 const firebaseConfig = {
    apiKey: "AIzaSyD6R_-Ufk37OKjUG27jRSrpjSHA0bPF1KU",
    authDomain: "deepfakeexperiment-573c8.firebaseapp.com",
    projectId: "deepfakeexperiment-573c8",
    storageBucket: "deepfakeexperiment-573c8.firebasestorage.app",
    messagingSenderId: "153438869115",
    appId: "1:153438869115:web:a3dfacf3ac4ec99ad3b4de",
    measurementId: "G-K689W1WYF4"
  };

const RUN_ID = "classroom-experiment-01";

const app = document.getElementById("app");

const ids = ["s1", "s2", "s3", "s4", "s5", "s6"];

const modalities = ["text", "audio", "video"];

const labels = {
    text: "Text only",
    audio: "Audio only",
    video: "Video with audio"
};

const originalResults = {
    text: 57,
    audio: 81,
    video: 86
};

let firebase;
let connection;
let stimuli = [];

let group;
let order = [];
let current = 0;
let responses = {};

let answerKey = {};
let participants = [];
let sessionOpen = false;


// ============================================
// FIREBASE CONNECTION
// ============================================

async function connectFirebase() {

    if (firebase) return firebase;

    if (!connection) {

        connection = (async () => {

            const [application, authentication, firestore] =
                await Promise.all([

                    import("https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js"),

                    import("https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js"),

                    import("https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js")

                ]);

            const firebaseApp =
                application.initializeApp(firebaseConfig);

            firebase = {
                ...authentication,
                ...firestore,

                auth: authentication.getAuth(firebaseApp),

                db: firestore.getFirestore(firebaseApp)
            };

            return firebase;

        })().catch(error => {
            connection = null;
            throw error;
        });
    }

    let timer;

    try {
        return await Promise.race([
            connection,
            new Promise((_, reject) => {
                timer = setTimeout(() => {
                    reject(new Error(
                        "Firebase connection timed out. Check your internet connection."
                    ));
                }, 15000);
            })
        ]);
    } finally {
        clearTimeout(timer);
    }
}


// ============================================
// HELPER FUNCTIONS
// ============================================

function $(id) {
    return document.getElementById(id);
}

function errorMessage(message) {
    if ($("error")) {
        $("error").textContent = message;
    }
}

function shuffle(array) {

    const result = [...array];

    for (let i = result.length - 1; i > 0; i--) {

        const j = Math.floor(Math.random() * (i + 1));

        [result[i], result[j]] =
            [result[j], result[i]];
    }

    return result;
}

function getModality(id, assignedGroup) {

    const index = ids.indexOf(id);

    return modalities[
        (Math.floor(index / 2) + assignedGroup) % 3
    ];
}

function validKey(key) {

    return ids.every(id =>
        ["real", "fake"].includes(key[id])
    ) && [0, 2, 4].every(i =>
        key[ids[i]] !== key[ids[i + 1]]
    );
}

function runRef() {

    return firebase.doc(
        firebase.db,
        "runs",
        RUN_ID
    );
}

function keyRef() {

    return firebase.doc(
        firebase.db,
        "runs",
        RUN_ID,
        "private",
        "answerKey"
    );
}

function responsesRef() {

    return firebase.collection(
        firebase.db,
        "runs",
        RUN_ID,
        "responses"
    );
}


// ============================================
// PARTICIPANT: WELCOME SCREEN
// ============================================

function showWelcome() {

    app.innerHTML = `
        <div class="card">

            <h1>Can you tell what's real?</h1>

            <p>
                You will encounter six short political
                speeches in different media formats.
            </p>

            <p>
                For each speech, decide whether it is
                authentic or fabricated and rate
                your confidence.
            </p>

            <p>
                Please answer independently and use
                headphones when listening.
            </p>

            <p class="muted">
                Participation is voluntary.
                No names or email addresses are requested.
                Only aggregate results will be presented.
                Some content was fabricated for research.
            </p>

            <button class="full" id="startButton">
                Start Experiment
            </button>

            <p class="error" id="error"></p>

        </div>
    `;

    $("startButton").onclick = startExperiment;
}


// ============================================
// PARTICIPANT: START
// ============================================

async function startExperiment() {

    $("startButton").disabled = true;
    errorMessage("Loading experiment...");

    try {

        const materials = await import("./stimuli.js");

        stimuli = materials.stimuli;

        if (
            stimuli.length !== 6 ||
            ids.some((id, i) =>
                stimuli[i].id !== id ||
                !stimuli[i].speaker.trim() ||
                !stimuli[i].transcript.trim() ||
                !stimuli[i].audio ||
                !stimuli[i].video
            )
        ) {
            throw new Error(
                "The presenter has not configured the speeches yet."
            );
        }

        await connectFirebase();

        await firebase.auth.authStateReady();

        if (
            firebase.auth.currentUser &&
            !firebase.auth.currentUser.isAnonymous
        ) {
            throw new Error(
                "Please use a private browser window for participation."
            );
        }

        if (!firebase.auth.currentUser) {

            await firebase.signInAnonymously(
                firebase.auth
            );
        }

        const session = await firebase.getDoc(runRef());

        if (
            !session.exists() ||
            session.data().open !== true
        ) {
            throw new Error(
                "Participation is not open yet."
            );
        }

        const existing = await firebase.getDoc(
            firebase.doc(
                responsesRef(),
                firebase.auth.currentUser.uid
            )
        );

        if (existing.exists()) {
            showCompletion();
            return;
        }

        group = Math.floor(Math.random() * 3);

        order = shuffle(stimuli);

        current = 0;
        responses = {};

        showQuestion();

    } catch (error) {

        errorMessage(error.message);

        $("startButton").disabled = false;
    }
}


// ============================================
// PARTICIPANT: QUESTIONS
// ============================================

function showQuestion() {

    const stimulus = order[current];

    const modality = getModality(
        stimulus.id,
        group
    );

    const progress =
        ((current + 1) / 6) * 100;

    app.innerHTML = `

        <small>Speech ${current + 1} of 6</small>

        <div class="progress">
            <div class="progress-fill"
                 style="width:${progress}%">
            </div>
        </div>

        <div class="card">

            <small>${labels[modality]}</small>

            <h2 id="speaker"></h2>

            <div id="media"></div>

        </div>

        <form id="questionForm" class="card">

            <h3>Is this speech authentic or fabricated?</h3>

            <div class="options">

                <label class="option">
                    <input type="radio"
                           name="judgment"
                           value="real"
                           required>
                    Authentic
                </label>

                <label class="option">
                    <input type="radio"
                           name="judgment"
                           value="fake"
                           required>
                    Fabricated
                </label>

            </div>

            <h3>How confident are you?</h3>

            <div class="options">

                ${[1,2,3,4,5].map(n => `
                    <label class="option">
                        <input type="radio"
                               name="confidence"
                               value="${n}"
                               required>
                        ${n}
                    </label>
                `).join("")}

            </div>

            <p class="muted">
                1 — Not confident at all<br>
                5 — Completely confident
            </p>

            <button id="nextButton"
                    class="full"
                    type="submit">

                ${current === 5
                    ? "Submit Responses"
                    : "Next Speech"}

            </button>

            <p class="error" id="error"></p>

        </form>
    `;

    $("speaker").textContent = stimulus.speaker;

    if (modality === "text") {

    const paragraph = document.createElement("p");

    paragraph.className = "transcript";
    paragraph.textContent = stimulus.transcript;

    $("media").appendChild(paragraph);

} else if (modality === "video") {

    const video = document.createElement("video");

    video.src = stimulus.video;
    video.controls = true;
    video.playsInline = true;
    video.preload = "metadata";

    $("media").appendChild(video);

    $("nextButton").disabled = true;

    video.addEventListener("ended", () => {
        $("nextButton").disabled = false;
    });

    video.addEventListener("error", () => {
        errorMessage(
            "Video could not load. Notify the presenter."
        );
    });

    const instruction = document.createElement("small");

    instruction.textContent =
        "Watch the complete recording before continuing.";

    $("media").appendChild(instruction);
  

} else if (modality === "audio") {

    const audio = document.createElement("audio");

    audio.controls = true;
    audio.preload = "metadata";
    audio.src = stimulus.audio;

    $("media").appendChild(audio);

    $("nextButton").disabled = true;

    audio.addEventListener("ended", () => {
        $("nextButton").disabled = false;
    });

    audio.addEventListener("error", () => {
        errorMessage(
            "Audio could not load. Notify the presenter."
        );
    });

    const instruction = document.createElement("small");

    instruction.textContent =
        "Listen to the complete recording before continuing.";

    $("media").appendChild(instruction);
}
    $("questionForm").onsubmit = async event => {

        event.preventDefault();

        if ($("nextButton").disabled) return;

        const data = new FormData(event.target);

        responses[stimulus.id] = {

            judgment: data.get("judgment"),

            confidence: Number(
                data.get("confidence")
            )
        };

        if (current === 5) {

            await submitResponses();

        } else {

            current++;

            showQuestion();
        }
    };

    window.scrollTo(0, 0);
}


// ============================================
// PARTICIPANT: SAVE RESPONSES
// ============================================

async function submitResponses() {

    $("nextButton").disabled = true;
    $("nextButton").textContent = "Submitting...";

    try {

        const responseRef = firebase.doc(
            responsesRef(),
            firebase.auth.currentUser.uid
        );

        const existing = await firebase.getDoc(
            responseRef
        );

        if (!existing.exists()) {

            await firebase.setDoc(responseRef, {

                group: group,

                answers: responses,

                submittedAt: firebase.serverTimestamp()
            });
        }

        showCompletion();

    } catch (error) {

        errorMessage(error.message);

        $("nextButton").disabled = false;

        $("nextButton").textContent =
            "Retry Submission";
    }
}


function showCompletion() {

    app.innerHTML = `

        <div class="card">

            <h1>Thank you!</h1>

            <p>Your responses have been submitted.</p>

            <p>
                Please wait for the classroom
                results and discussion.
            </p>

        </div>
    `;
}


// ============================================
// ADMIN: LOGIN
// ============================================

function showLogin() {

    app.innerHTML = `

        <div class="card">

            <h1>Presenter Dashboard</h1>

            <form id="loginForm">

                <label>Email</label>

                <input type="email"
                       id="email"
                       required>

                <label>Password</label>

                <input type="password"
                       id="password"
                       required>

                <button class="full" id="loginButton">
                    Sign In
                </button>

            </form>

            <p class="error" id="error"></p>

        </div>
    `;

    $("loginForm").onsubmit = async event => {

        event.preventDefault();

        $("loginButton").disabled = true;

        errorMessage("Connecting to Firebase...");

        try {

            await connectFirebase();

            const login =
                await firebase.signInWithEmailAndPassword(

                    firebase.auth,

                    $("email").value,

                    $("password").value

                );

            const admin = await firebase.getDoc(

                firebase.doc(

                    firebase.db,

                    "admins",

                    login.user.uid

                )
            );

            if (
                !admin.exists() ||
                admin.data().enabled !== true
            ) {
                await firebase.signOut(firebase.auth);

                throw new Error(
                    "This account is not an authorized presenter."
                );
            }

            showDashboard();

        } catch (error) {

            errorMessage(error.message);

            $("loginButton").disabled = false;
        }
    };
}


// ============================================
// ADMIN: DASHBOARD
// ============================================

function showDashboard() {

    app.innerHTML = `

        <h1>Classroom Results</h1>

        <div class="card" id="controls">

            <h2>Experiment Controls</h2>

            <p id="status">Loading...</p>

            <button id="open">
                Open Participation
            </button>

            <button id="close" class="secondary">
                Close Participation
            </button>

            <button id="copy" class="secondary">
                Copy Participant Link
            </button>

            <button id="logout" class="secondary">
                Sign Out
            </button>

            <p class="error" id="error"></p>

        </div>

        <div class="card" id="keyPanel">

            <h2>Private Answer Key</h2>

            <form id="keyForm">

                ${ids.map(id => `

                    <label>${id.toUpperCase()}</label>

                    <select name="${id}" required>

                        <option value="">
                            Select correct answer
                        </option>

                        <option value="real">
                            Authentic
                        </option>

                        <option value="fake">
                            Fabricated
                        </option>

                    </select>

                `).join("")}

                <button>Save Answer Key</button>

            </form>

            <p id="keyMessage"></p>

        </div>

        <div class="card">

            <div class="statistics">

                <div class="stat">
                    <div class="number" id="count">0</div>
                    Participants
                </div>

                <div class="stat">
                    <div class="number" id="judgments">0</div>
                    Judgments
                </div>

                <div class="stat">
                    <div class="number" id="accuracy">—</div>
                    Accuracy
                </div>

            </div>

        </div>

        <div class="card">

            <h2>Accuracy by Media Format</h2>

            <p class="muted">
                Green — Classroom results<br>
                Blue — Original research
            </p>

            <div id="results"></div>

            <p class="muted" id="groups"></p>

            <button id="present" class="secondary">
                Presentation Mode
            </button>

            <button id="export" class="secondary">
                Export CSV
            </button>

        </div>
    `;

    $("open").onclick = () => setSession(true);

    $("close").onclick = () => setSession(false);

    $("keyForm").onsubmit = saveKey;

    $("export").onclick = exportCSV;

    $("present").onclick = () => {

        const hidden = !$("controls").hidden;

        $("controls").hidden = hidden;
        $("keyPanel").hidden = hidden;
        $("export").hidden = hidden;

        $("present").textContent = hidden
            ? "Exit Presentation Mode"
            : "Presentation Mode";
    };

    $("copy").onclick = async () => {

        const url = new URL(location.href);

        url.search = "";

        try {

            await navigator.clipboard.writeText(url.href);

            alert("Participant link copied.");

        } catch {

            prompt("Participant link:", url.href);
        }
    };

    $("logout").onclick = async () => {

        await firebase.signOut(firebase.auth);

        location.reload();
    };

    firebase.onSnapshot(

        runRef(),

        snapshot => {

            sessionOpen = snapshot.exists() &&
                snapshot.data().open === true;

            $("status").textContent = sessionOpen
                ? "Participation is OPEN"
                : "Participation is CLOSED";
        },

        error => errorMessage(error.message)
    );

    firebase.onSnapshot(

        keyRef(),

        snapshot => {

            answerKey = snapshot.exists()
                ? snapshot.data().key
                : {};

            for (const id of ids) {

                $("keyForm").elements[id].value =
                    answerKey[id] || "";
            }

            calculateResults();
        },

        error => errorMessage(error.message)
    );

    firebase.onSnapshot(

        responsesRef(),

        snapshot => {

            participants = snapshot.docs.map(
                document => document.data()
            );

            calculateResults();
        },

        error => errorMessage(error.message)
    );
}


// ============================================
// ADMIN: SAVE ANSWER KEY
// ============================================

async function saveKey(event) {

    event.preventDefault();

    const key = Object.fromEntries(
        new FormData(event.target)
    );

    if (sessionOpen) {

        $("keyMessage").textContent =
            "Close participation before editing the key.";

        return;
    }

    if (!validKey(key)) {

        $("keyMessage").textContent =
            "Each pair must contain one authentic and one fabricated speech.";

        return;
    }

    try {

        await firebase.setDoc(keyRef(), { key });

        answerKey = key;

        $("keyMessage").textContent =
            "Answer key saved.";

    } catch (error) {

        $("keyMessage").textContent =
            error.message;
    }
}


// ============================================
// ADMIN: OPEN AND CLOSE EXPERIMENT
// ============================================

async function setSession(open) {

    if (open && !validKey(answerKey)) {

        errorMessage("Save the answer key first.");

        return;
    }

    try {

        await firebase.setDoc(
            runRef(),
            { open }
        );

        errorMessage("");

    } catch (error) {

        errorMessage(error.message);
    }
}


// ============================================
// ADMIN: CALCULATE LIVE RESULTS
// ============================================

function calculateResults() {

    $("count").textContent = participants.length;

    $("judgments").textContent =
        participants.length * 6;

    if (!validKey(answerKey)) {
        $("results").textContent =
            "Configure the private answer key first.";
        return;
    }

    const createStats = () => ({
        total: 0,
        correct: 0,
        confidence: 0,

        tp: 0,
        tn: 0,
        fp: 0,
        fn: 0,

        correctConfidence: 0,
        incorrectConfidence: 0,

        highConfidenceTotal: 0,
        highConfidenceErrors: 0
    });

    const stats = {
        text: createStats(),
        audio: createStats(),
        video: createStats()
    };

    const overall = createStats();

    const speechStats = Object.fromEntries(
        ids.map(id => [id, createStats()])
    );

    const confidenceStats = {};

    for (let i = 1; i <= 5; i++) {
        confidenceStats[i] = {
            total: 0,
            correct: 0
        };
    }

    const groupCounts = [0, 0, 0];

    const comparison = {
        videoBetter: 0,
        textBetter: 0,
        equal: 0
    };

    function percentage(numerator, denominator) {

        return denominator
            ? (numerator / denominator * 100)
                .toFixed(1) + "%"
            : "—";
    }

    function average(sum, count) {

        return count
            ? (sum / count).toFixed(2)
            : "—";
    }

    function update(stat, answer, truth) {

        const correct = answer.judgment === truth;

        stat.total++;
        stat.confidence += answer.confidence;

        if (correct) {
            stat.correct++;
            stat.correctConfidence += answer.confidence;
        } else {
            stat.incorrectConfidence += answer.confidence;
        }

        if (truth === "fake" &&
            answer.judgment === "fake") {
            stat.tp++;
        }

        if (truth === "real" &&
            answer.judgment === "real") {
            stat.tn++;
        }

        if (truth === "real" &&
            answer.judgment === "fake") {
            stat.fp++;
        }

        if (truth === "fake" &&
            answer.judgment === "real") {
            stat.fn++;
        }

        if (answer.confidence >= 4) {

            stat.highConfidenceTotal++;

            if (!correct) {
                stat.highConfidenceErrors++;
            }
        }
    }

    participants.forEach(participant => {

        groupCounts[participant.group]++;

        const personalScores = {
            text: 0,
            audio: 0,
            video: 0
        };

        Object.entries(participant.answers)
            .forEach(([id, answer]) => {

                const modality = getModality(
                    id,
                    participant.group
                );

                const truth = answerKey[id];

                const correct =
                    answer.judgment === truth;

                update(stats[modality], answer, truth);

                update(overall, answer, truth);

                update(speechStats[id], answer, truth);

                confidenceStats[answer.confidence].total++;

                if (correct) {

                    personalScores[modality]++;

                    confidenceStats[
                        answer.confidence
                    ].correct++;
                }
            });

        if (personalScores.video > personalScores.text) {

            comparison.videoBetter++;

        } else if (
            personalScores.text > personalScores.video
        ) {

            comparison.textBetter++;

        } else {

            comparison.equal++;
        }
    });

    $("accuracy").textContent = percentage(
        overall.correct,
        overall.total
    );

    // =====================================
    // ACCURACY BY MODALITY
    // =====================================

    let html = modalities.map(modality => {

        const s = stats[modality];

        const accuracy = s.total
            ? s.correct / s.total * 100
            : 0;

        return `

            <h3>${labels[modality]}</h3>

            Classroom:
            ${percentage(s.correct, s.total)}

            <div class="bar">
                <div class="bar-fill"
                    style="width:${accuracy}%">
                </div>
            </div>

            Original research:
            ${originalResults[modality]}%

            <div class="bar">
                <div class="bar-fill original"
                    style="width:${originalResults[modality]}%">
                </div>
            </div>

            <p class="muted">
                Judgments: ${s.total}<br>
                Average confidence:
                ${average(s.confidence, s.total)}/5
            </p>

        `;
    }).join("");

    // =====================================
    // AUTHENTIC VS FABRICATED
    // =====================================

    html += `

        <hr>

        <h2>Authentic vs. Fabricated Detection</h2>

        <div class="table-wrapper">
            <table class="results-table">

                <thead>
                    <tr>
                        <th>Modality</th>
                        <th>Authentic</th>
                        <th>Fabricated</th>
                    </tr>
                </thead>

                <tbody>

                    ${modalities.map(modality => {

                        const s = stats[modality];

                        return `
                            <tr>
                                <td>${labels[modality]}</td>
                                <td>
                                    ${percentage(
                                        s.tn, s.tn + s.fp
                                    )}
                                </td>
                                <td>
                                    ${percentage(
                                        s.tp, s.tp + s.fn
                                    )}
                                </td>
                            </tr>
                        `;
                    }).join("")}

                </tbody>
            </table>
        </div>
    `;

    // =====================================
    // CONFUSION MATRIX
    // =====================================

    html += `

        <hr>

        <h2>Confusion Matrix</h2>

        <div class="table-wrapper">
            <table class="results-table">

                <tr>
                    <th>Ground truth</th>
                    <th>Answered Real</th>
                    <th>Answered Fake</th>
                </tr>

                <tr>
                    <th>Authentic</th>

                    <td class="correct-cell">
                        ${overall.tn}
                        <br><small>True Negative</small>
                    </td>

                    <td class="incorrect-cell">
                        ${overall.fp}
                        <br><small>False Positive</small>
                    </td>
                </tr>

                <tr>
                    <th>Fabricated</th>

                    <td class="incorrect-cell">
                        ${overall.fn}
                        <br><small>False Negative</small>
                    </td>

                    <td class="correct-cell">
                        ${overall.tp}
                        <br><small>True Positive</small>
                    </td>
                </tr>

            </table>
        </div>

        <p>
            False positive rate:
            ${percentage(
                overall.fp,
                overall.fp + overall.tn
            )}
        </p>

        <p>
            False negative rate:
            ${percentage(
                overall.fn,
                overall.fn + overall.tp
            )}
        </p>
    `;

    // =====================================
    // CONFIDENCE ANALYSIS
    // =====================================

    html += `

        <hr>

        <h2>Confidence vs. Correctness</h2>

        <div class="statistics">

            <div class="stat">

                <div class="number">
                    ${average(
                        overall.correctConfidence,
                        overall.correct
                    )}
                </div>

                Confidence when correct

            </div>

            <div class="stat">

                <div class="number">
                    ${average(
                        overall.incorrectConfidence,
                        overall.total - overall.correct
                    )}
                </div>

                Confidence when incorrect

            </div>

            <div class="stat">

                <div class="number">
                    ${percentage(
                        overall.highConfidenceErrors,
                        overall.highConfidenceTotal
                    )}
                </div>

                High-confidence error rate

            </div>

        </div>

        <h3>Accuracy by Confidence Rating</h3>

        ${Object.entries(confidenceStats)
            .map(([rating, s]) => {

                const accuracy = s.total
                    ? s.correct / s.total * 100
                    : 0;

                return `

                    <p>
                        Confidence ${rating}/5:
                        ${percentage(s.correct, s.total)}
                        (${s.total} judgments)
                    </p>

                    <div class="bar">
                        <div class="bar-fill"
                            style="width:${accuracy}%">
                        </div>
                    </div>

                `;
            }).join("")}
    `;

    // =====================================
    // ACCURACY PER SPEECH
    // =====================================

    html += `

        <hr>

        <h2>Accuracy by Individual Speech</h2>

        <div class="table-wrapper">
            <table class="results-table">

                <tr>
                    <th>Speech</th>
                    <th>Correct / Total</th>
                    <th>Accuracy</th>
                    <th>Confidence</th>
                </tr>

                ${ids.map(id => {

                    const s = speechStats[id];

                    return `

                        <tr>

                            <td>${id.toUpperCase()}</td>

                            <td>
                                ${s.correct}/${s.total}
                            </td>

                            <td>
                                ${percentage(
                                    s.correct, s.total
                                )}
                            </td>

                            <td>
                                ${average(
                                    s.confidence, s.total
                                )}/5
                            </td>

                        </tr>

                    `;
                }).join("")}

            </table>
        </div>
    `;

    // =====================================
    // WITHIN-PARTICIPANT COMPARISON
    // =====================================

    html += `

        <hr>

        <h2>Video vs. Text Performance</h2>

        <div class="statistics">

            <div class="stat">

                <div class="number">
                    ${comparison.videoBetter}
                </div>

                Better with video

            </div>

            <div class="stat">

                <div class="number">
                    ${comparison.equal}
                </div>

                Equal performance

            </div>

            <div class="stat">

                <div class="number">
                    ${comparison.textBetter}
                </div>

                Better with text

            </div>

        </div>

        <p class="muted">
            Descriptive classroom results.
            The sample size is small and the
            comparison is not a statistical
            significance test.
        </p>
    `;

    $("results").innerHTML = html;

    $("groups").textContent =
        "Group A: " + groupCounts[0] +
        " | Group B: " + groupCounts[1] +
        " | Group C: " + groupCounts[2];
}

// ============================================
// ADMIN: EXPORT DATA
// ============================================

function exportCSV() {

    if (!validKey(answerKey)) {

        alert("Configure the answer key first.");

        return;
    }

    const rows = [
        "Participant,Group,Speech,Modality,Judgment,Confidence,GroundTruth,Correct"
    ];

    participants.forEach((participant, index) => {

        Object.entries(participant.answers)
            .forEach(([id, answer]) => {

                rows.push([

                    index + 1,

                    participant.group + 1,

                    id,

                    getModality(id, participant.group),

                    answer.judgment,

                    answer.confidence,

                    answerKey[id],

                    answer.judgment === answerKey[id]
                        ? 1 : 0

                ].join(","));
            });
    });

    const blob = new Blob(

        [rows.join("\n")],

        { type: "text/csv" }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;

    link.download = "classroom-results.csv";

    link.click();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
}


// ============================================
// START APPLICATION IMMEDIATELY
// ============================================

const params = new URLSearchParams(location.search);

if (params.get("admin") === "true") {

    showLogin();

} else {

    showWelcome();
}
