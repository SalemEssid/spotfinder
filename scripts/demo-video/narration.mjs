// Narration of the demo video: `say` is what the voice reads (written for an English voice),
// `sub` is the subtitle on screen (keeps the French names of the interface).
export const SEGMENTS = [
  // Opening
  {
    id: 'intro1',
    say: 'Hi, and welcome to SpotFinder, a web app by Group 6.',
    sub: 'Hi, and welcome to SpotFinder, a web app by Group 6.',
  },
  {
    id: 'intro2',
    say: 'It helps students find a place to work near Sup Com, right now: a quiet café, a library, or a coworking space, with a live crowd level shared by the community.',
    sub: 'It helps students find a place to work near SUP’COM, right now: a quiet café, a library or a coworking space, with a live crowd level shared by the community.',
  },
  {
    id: 'intro3',
    say: "It's built with Angular, an Express API, and a Postgres database. Let's see them working together.",
    sub: 'It’s built with Angular, an Express API and a PostgreSQL database. Let’s see them working together.',
  },
  // How to watch
  {
    id: 'layout',
    say: 'On the left is the real application, running in production mode. On the right, behind the scenes: every request the page sends to our API, and the tables it reaches in the database.',
    sub: 'On the left, the real application in production mode. On the right, behind the scenes: every request the page sends to our API, and the tables it reaches in the database.',
  },
  // 1 Home
  {
    id: 'home',
    say: 'The home page lists the places near Sup Com, each with its crowd level right now. It all comes from a single API call.',
    sub: 'The home page lists the places near SUP’COM, each with its crowd level right now. It all comes from one call: GET /api/spots.',
  },
  // 2 Explorer
  {
    id: 'explorer1',
    say: 'Quiet is already selected, so one click on Search opens the Explorer. The filters live in the address bar, so a search can be shared, and it survives a refresh.',
    sub: '“Silencieux” is already selected, so one click on “Rechercher” opens the Explorer. The filters live in the URL: a search can be shared, and survives a refresh.',
  },
  {
    id: 'explorer2',
    say: 'Each new filter sends a new request, and the list and the map update together. Here: quiet places with fast Wi-Fi.',
    sub: 'Each new filter sends a new request, and the list and the map update together. Here: quiet places with fast Wi-Fi.',
  },
  {
    id: 'explorer3',
    say: 'Hovering a card highlights its pin on the map.',
    sub: 'Hovering a card highlights its pin on the map.',
  },
  // 3 Place page
  {
    id: 'place',
    say: "Let's open this library. The page asks the API for the place and its reviews. The crowd estimate is computed on the server, from the recent reports.",
    sub: 'Let’s open this library. The page asks the API for the place and its reviews. The crowd estimate is computed on the server, from the recent reports.',
  },
  // 4 Login
  {
    id: 'login1',
    say: "To report the crowd level, we need an account. So the I'm here button takes us to the login page, and it will bring us back.",
    sub: 'To report the crowd level, we need an account. So “Je suis ici” takes us to the login page, and will bring us back.',
  },
  {
    id: 'login2',
    say: 'The API checks the password against its bee-crypt hash, then opens a session in an H T T P only cookie, that scripts cannot read.',
    sub: 'The API checks the password against its bcrypt hash, then opens a session: a JWT in an httpOnly cookie that scripts cannot read.',
  },
  {
    id: 'login3',
    say: 'And in the database, the password itself is never stored. Only its hash.',
    sub: 'And in the database, the password itself is never stored. Only its hash.',
  },
  // 5 Je suis ici
  {
    id: 'report1',
    say: "We're back, and the report sheet opened by itself. Let's say the place is packed.",
    sub: 'We’re back, and the report sheet opened by itself. Let’s say the place is packed: “Saturé”.',
  },
  {
    id: 'report2',
    say: 'The meter moves at once, and the server confirms with the new estimate.',
    sub: 'The meter moves at once, and the server confirms with the new estimate.',
  },
  {
    id: 'report3',
    say: 'The report is now a new row in the live reports table. Each report counts a little less as it gets older.',
    sub: 'The report is now a new row in the live_reports table. Each report counts a little less as it gets older.',
  },
  // 6 15-minute rule
  {
    id: 'limit1',
    say: 'Each person can report once every fifteen minutes, and the button tells us when the next report is allowed.',
    sub: 'Each person can report once every 15 minutes, and the button tells us when the next report is allowed.',
  },
  {
    id: 'limit2',
    say: 'And this rule lives on the server. A second report, sent straight to the API, is refused with a four twenty-nine error.',
    sub: 'And this rule lives on the server: a second report sent straight to the API is refused with a 429 error.',
  },
  // 7 Favourites
  {
    id: 'fav1',
    say: 'Adding a favourite sends a PUT request.',
    sub: 'Adding a favourite sends a PUT request to /api/me/favorites.',
  },
  {
    id: 'fav2',
    say: "In the database, it's one row per member and place, so it can never be added twice.",
    sub: 'In the database, it’s one row per member and place, so it can never be added twice.',
  },
  // 8 Edit a review
  {
    id: 'review1',
    say: 'Last, updating data. In my account, the edit button opens the same review form, already filled in.',
    sub: 'Last, updating data. In “Mon espace”, “Modifier” opens the same review form, already filled in.',
  },
  {
    id: 'review2',
    say: 'We change the comment, and save. The API validates the data, and checks that the review really belongs to us. Otherwise, it answers four oh three.',
    sub: 'We change the comment and save. The API validates the data and checks that the review really belongs to us. Otherwise, it answers 403.',
  },
  {
    id: 'review3',
    say: 'The row is updated, and the updated at column records when.',
    sub: 'The row is updated, and the updated_at column records when.',
  },
  // Closing
  {
    id: 'outro1',
    say: 'To sum up: every screen comes from our REST API, and every action is saved in Postgres.',
    sub: 'To sum up: every screen comes from our REST API, and every action is saved in PostgreSQL.',
  },
  {
    id: 'outro2',
    say: 'Twenty-two endpoints, eight tables, one hundred and sixty-eight automated tests, and a Lighthouse score of up to one hundred on desktop.',
    sub: '22 endpoints, 8 tables, 168 automated tests, and a Lighthouse desktop score of up to 100.',
  },
  { id: 'outro3', say: 'Thanks for watching!', sub: 'Thanks for watching!' },
];
