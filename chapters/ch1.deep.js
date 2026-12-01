// Chapter 1 deep dive, part 1 (hook + first half of the sections). Authoring guide: docs/AUTHORING.md
DDIA.registerDeepDive("ch1", {
  hook: `
<p>Imagine a five-person startup with a photo-sharing app. The company and the night below are made up, but these are common ways for things to go wrong. Under the hood, the team's own code ties four off-the-shelf systems together. PostgreSQL holds users and photo records, Redis caches hot feeds, and Elasticsearch handles search. A job queue sends new uploads to workers that make thumbnails.</p>
<p>At 9:02 pm on a Friday, a celebrity with 30 million followers links to the app. Within ten minutes, traffic is 40 times normal and the database primary is pinned at 100% CPU. Yet the dashboard's <em>average</em> response time still looks tolerable. Meanwhile, the 99th percentile has jumped from 200 ms to 9 seconds, and one upload in a hundred times out.</p>
<p>To help, an engineer raises the cache size in the config file and pushes it to every server at once. A typo in the file takes down the whole site.</p>
<p>Six months later the app is doing fine, bigger than ever. But nobody dares touch the cache-invalidation code someone wrote at 2 am that night.</p>
<p>That one night contains this whole chapter. The typo and the outage are about <strong>reliability</strong>: how a fault differs from a failure, and why human changes cause so many outages. The celebrity link and the 9-second p99 are about <strong>scalability</strong>. Which load parameter matters, and how does fan-out multiply the work? The dashboard shows how an average can hide the slowdown.</p>
<p>The code nobody will touch is about <strong>maintainability</strong>: operability and accidental complexity. For the parent who stored every photo of their children in that app, a corrupted database is not a minor bug. That's why these three concerns frame the entire book.</p>`,
  sections: [
    // ------------------------------------------------------------------
    {
      id: "data-systems",
      title: "Your application is now a data system",
      kicker: "Motivation",
      concepts: ["data-intensive", "composite-data-system", "nonfunctional-requirements"],
      blocks: [
        { type: "callout", tone: "insight", title: "In plain words", html: `<p>When you upload a photo, the app has to save it, make it show up in search and make a thumbnail. If you build the app, it's your job to make sure all those pieces work together.</p>` },
        {
          type: "problem",
          html: `<p>The textbook picture of a web app is one program talking to one relational database. Real features don't look like that. Posting a photo in our hypothetical app writes a row to PostgreSQL. It also deletes a stale entry in Redis, updates an Elasticsearch document and enqueues a thumbnail job. No single tool is good at durable storage, fast lookups, full-text search and background work all at once.</p>
<p>It's tempting to treat each tool as a black box and assume its guarantees cover the whole system. They don't. Suppose the app writes the database, then crashes before it touches the cache. Users keep seeing the old caption until the cache entry expires. PostgreSQL did its job, and so did Redis. The <em>system</em> is still wrong, and no component's documentation will warn you.</p>`,
        },
        {
          type: "idea",
          html: `<p>Once you combine databases, caches, indexes and queues behind an API, you have built a new, special-purpose data system. Its reliability, scalability and maintainability are your design problem, not your vendors'.</p>`,
        },
        {
          type: "text",
          html: `<p>Many applications today are <strong>data-intensive</strong> rather than compute-intensive. Raw CPU power is rarely what limits them. The hard parts are the amount of data, its complexity, and how fast it changes. A photo app does very little arithmetic. It spends its life storing, finding, copying and invalidating bytes.</p>
<p>Such applications are assembled from a handful of standard building blocks, each with one job:</p>
<ul>
<li><strong>Databases</strong> store data so that you, or another program, can find it again later.</li>
<li><strong>Caches</strong> remember the result of an expensive operation so the next read is fast.</li>
<li><strong>Search indexes</strong> let users look things up by keyword or filter in various ways.</li>
<li><strong>Stream processing</strong> sends messages to other processes, to be handled asynchronously.</li>
<li><strong>Batch processing</strong> periodically crunches a large pile of accumulated data.</li>
</ul>
<p>These blocks come so well packaged that most engineers pick a storage engine rather than write one. Even picking is harder than it sounds. Databases have different characteristics, and there are many ways to build a cache. A real feature usually needs several blocks at once, wired together like this:</p>`,
        },
        {
          type: "diagram",
          title: "One API, five systems behind it",
          caption: "The client sees a single API. Behind it, application code tries the cache first and falls back to the database. It sends keyword queries to the search index and hands slow work to a queue. No vendor supplies the amber dashed arrows: your code must keep the cache and index in step with the database on every write.",
          svg: `<svg viewBox="0 0 400 470" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="A client calls an API backed by application code, which talks to a cache, a primary database, a search index and a message queue feeding async workers">
<defs>
<marker id="c1ds-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" style="fill: var(--viz-muted)"/></marker>
<marker id="c1ds-w" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" style="fill: var(--viz-warn)"/></marker>
</defs>
<rect x="20" y="8" width="92" height="34" rx="8" style="fill: var(--viz-c6-soft); stroke: var(--viz-c6); stroke-width: 1.5"/>
<text x="66" y="30" text-anchor="middle" font-size="13" font-weight="700">Client</text>
<line x1="12" y1="60" x2="388" y2="60" style="stroke: var(--viz-muted); stroke-width: 1.2; stroke-dasharray: 5 4; fill: none"/>
<text x="388" y="53" text-anchor="end" font-size="12" style="fill: var(--viz-muted)">API: hides everything below</text>
<rect x="8" y="70" width="384" height="392" rx="14" style="fill: none; stroke: var(--viz-c1); stroke-width: 1.5; stroke-dasharray: 6 5"/>
<line x1="66" y1="42" x2="66" y2="82" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1ds-a)"/>
<rect x="20" y="84" width="92" height="320" rx="10" style="fill: var(--viz-node); stroke: var(--viz-node-stroke); stroke-width: 1.5"/>
<text x="66" y="238" text-anchor="middle" font-size="13" font-weight="700">Application</text>
<text x="66" y="255" text-anchor="middle" font-size="13" font-weight="700">code</text>
<rect x="240" y="84" width="148" height="50" rx="8" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="314" y="105" text-anchor="middle" font-size="13" font-weight="700">Cache</text>
<text x="314" y="123" text-anchor="middle" font-size="12" style="fill: var(--viz-muted)">Redis, Memcached</text>
<text x="176" y="100" text-anchor="middle" font-size="12">read: cache first</text>
<line x1="112" y1="110" x2="238" y2="110" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1ds-a)"/>
<line x1="112" y1="124" x2="238" y2="124" style="stroke: var(--viz-warn); stroke-width: 2; stroke-dasharray: 5 4; fill: none" marker-end="url(#c1ds-w)"/>
<rect x="240" y="150" width="148" height="50" rx="8" style="fill: var(--viz-c1-soft); stroke: var(--viz-c1); stroke-width: 1.5"/>
<text x="314" y="171" text-anchor="middle" font-size="13" font-weight="700">Primary database</text>
<text x="314" y="189" text-anchor="middle" font-size="12" style="fill: var(--viz-muted)">PostgreSQL, MySQL</text>
<text x="176" y="166" text-anchor="middle" font-size="12">miss / every write</text>
<line x1="112" y1="176" x2="238" y2="176" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1ds-a)"/>
<rect x="240" y="216" width="148" height="50" rx="8" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="314" y="237" text-anchor="middle" font-size="13" font-weight="700">Search index</text>
<text x="314" y="255" text-anchor="middle" font-size="12" style="fill: var(--viz-muted)">Elasticsearch</text>
<text x="176" y="232" text-anchor="middle" font-size="12">search queries</text>
<line x1="112" y1="242" x2="238" y2="242" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1ds-a)"/>
<line x1="112" y1="256" x2="238" y2="256" style="stroke: var(--viz-warn); stroke-width: 2; stroke-dasharray: 5 4; fill: none" marker-end="url(#c1ds-w)"/>
<rect x="240" y="282" width="148" height="50" rx="8" style="fill: var(--viz-c3-soft); stroke: var(--viz-c3); stroke-width: 1.5"/>
<text x="314" y="303" text-anchor="middle" font-size="13" font-weight="700">Message queue</text>
<text x="314" y="321" text-anchor="middle" font-size="12" style="fill: var(--viz-muted)">Kafka, RabbitMQ</text>
<text x="176" y="298" text-anchor="middle" font-size="12">enqueue slow jobs</text>
<line x1="112" y1="308" x2="238" y2="308" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1ds-a)"/>
<line x1="314" y1="332" x2="314" y2="356" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1ds-a)"/>
<rect x="240" y="358" width="148" height="46" rx="8" style="fill: var(--viz-node); stroke: var(--viz-node-stroke); stroke-width: 1.5"/>
<text x="314" y="377" text-anchor="middle" font-size="13" font-weight="700">Async workers</text>
<text x="314" y="395" text-anchor="middle" font-size="12" style="fill: var(--viz-muted)">email, thumbnails</text>
<line x1="24" y1="424" x2="58" y2="424" style="stroke: var(--viz-warn); stroke-width: 2; stroke-dasharray: 5 4; fill: none"/>
<text x="66" y="428" font-size="12">on every write, your code keeps these in sync</text>
<text x="200" y="451" text-anchor="middle" font-size="13" font-weight="700" style="fill: var(--viz-c1)">Your new data system: its guarantees are yours</text>
</svg>`,
        },
        {
          type: "text",
          html: `<h3>Why lump them together as "data systems"?</h3>
<p>The traditional categories are blurring. Redis is a datastore, but people widely use it as a message queue. Apache Kafka is a message queue with durability that looks a lot like a database's. New tools often cover several uses rather than one box on a diagram. It makes more sense to treat them all as <strong>data systems</strong> with different trade-offs.</p>
<p>When no single tool meets all your requirements, give each tool the tasks it does well and join them with application code. The API hides the pieces from clients. You've built a special-purpose data system out of general-purpose parts, and you're its designer.</p>
<p>A promise such as "after a write, clients never see the old value from the cache" exists only in your code. Chapter 11 covers change data capture, and Chapter 12 covers derived data. They explain how to keep those promises without fragile dual writes from application code.</p>
<h3>A race that needs no crash</h3>
<p>A crash can break that promise, but so can an ordinary race. Here's an example beyond the book. Reader R misses in the cache and reads version 1 from the database. Before R finishes, writer W updates the database to version 2 and deletes the cache key. Then R puts version 1 into the cache, where it stays until it expires.</p>
<p>Every component did what its docs said it would, yet users see stale data. Facebook's memcache paper calls these <em>stale sets</em> and describes the leases Facebook added to prevent them. Chapter 7 covers race conditions, and Chapter 11 covers keeping derived data in sync. These races are yours to handle.</p>
<h3>The questions you now own</h3>
<p>Designing a data system raises questions no single component answers. How do you keep data correct and complete when something goes wrong inside? How do you give consistently good performance while parts are degraded? How do you scale to more load? What does a good API for the whole look like? Non-technical forces also shape the answers. They include the team's skills and experience, legacy dependencies and the deadline. Regulation matters too, as does the organization's tolerance for risk.</p>
<p>Requirements come in two kinds. <strong>Functional requirements</strong> say what the system does: store photos, return a feed, search by tag. <strong>Nonfunctional requirements</strong> are general properties such as security, reliability, compliance, scalability, compatibility and maintainability. Two systems with identical features can differ wildly in these properties. They are what bite at 9 pm on a Friday. The book concentrates on three.</p>`,
        },
        {
          type: "compare",
          title: "The three concerns this book is about",
          items: [
            {
              title: "Reliability",
              tone: "info",
              html: `<p>The system keeps working <strong>correctly</strong>, at the expected performance, even when hardware, software or people go wrong.</p><p><em>In the hook:</em> the config typo that took the whole site down.</p>`,
            },
            {
              title: "Scalability",
              tone: "info",
              html: `<p>There are <strong>reasonable ways to cope with growth</strong> in data volume, traffic or complexity.</p><p><em>In the hook:</em> the celebrity link, the pinned database and the 9-second p99.</p>`,
            },
            {
              title: "Maintainability",
              tone: "info",
              html: `<p>Many different people can <strong>keep operating and changing</strong> the system productively over the years.</p><p><em>In the hook:</em> the cache code nobody dares touch.</p>`,
            },
          ],
        },
        {
          type: "callout",
          tone: "mistake",
          html: `<p>"We chose PostgreSQL (or DynamoDB, or MongoDB), so our data layer is solved." Not quite. The composition is the system, and its correctness lives in the gaps between components. The cache might miss an invalidation. The index might update before the transaction commits. A queue might deliver a message twice. Most of this book explains how each piece behaves under faults and concurrency, so you can combine the pieces safely.</p>`,
        },
        {
          type: "realworld",
          items: [
            {
              org: "Facebook",
              title: "Memcache in front of MySQL",
              year: "2013",
              tag: "paper",
              html: `<p>"Scaling Memcache at Facebook" (NSDI 2013) describes a look-aside cache. Web servers read memcache, fall back to MySQL on a miss and fill the cache. On a write, they update MySQL and then delete the cache key. Daemons called mcsqueal tail each database's commit log. They broadcast deletes to the cache clusters in its region. Facebook added <em>leases</em> to guard against stale sets and thundering herds. Cache consistency was the application's job.</p>`,
            },
            {
              org: "The New York Times",
              title: "A message log as the source of truth",
              year: "2017",
              tag: "Kafka",
              html: `<p>The New York Times (NYT) described how it stored every article it had published since 1851 in a single Kafka topic called the "Monolog". It built search indexes and other services from that topic. Here, a "message queue" is the durable store.</p>`,
            },
            {
              org: "Redis",
              title: "A cache that is also a broker",
              tag: "queues",
              html: `<p>Redis lists have long backed job queues such as Resque and Sidekiq (Ruby). Redis 5.0 (2018) added Streams, an append-only log type with consumer groups.</p>`,
            },
            {
              org: "PostgreSQL",
              title: "One database, many roles",
              tag: "SQL",
              html: `<p>JSONB (9.4, 2014) brought document-style storage. <code>FOR UPDATE SKIP LOCKED</code> (9.5, 2016) made job queues practical in ordinary tables. One database now covers roles that used to need separate systems.</p>`,
            },
          ],
        },
        {
          type: "callout",
          tone: "modern",
          html: `<p>Since the book appeared, the boundaries have blurred further in both directions. PostgreSQL now handles queues and documents. The pgvector extension adds vector search. Redis gained a persistent log type, and some teams keep data in Kafka indefinitely as a system of record. Both "just use Postgres" and "a specialized store for each job" are live strategies today. The trade-off is fewer moving parts against each part's ceiling. The first helps operability and simplicity; the second affects scalability and specialized features.</p>`,
        },
        {
          type: "callout",
          tone: "interview",
          html: `<p>Drawing boxes labelled "cache", "DB" and "search" is the easy part. Interviewers want to know what happens between those boxes: <em>What if the database write succeeds and the cache delete fails? Which store is the source of truth? How does the search index catch up, and how stale may it be?</em></p>
<p>A good answer goes like this: name the source of truth, then say what each component promises. For example, search may lag by a few seconds, but the profile page always reads the database. Explain how you'd enforce it. Delete the cache entry after a write, with an expiry time (TTL) as a backstop. Or use change data capture from the database's log (Chapter 11) instead of dual writes from application code.</p>`,
        },
        {
          type: "quiz",
          q: "Your app writes a post to PostgreSQL, then deletes the cached copy in Redis and updates Elasticsearch, all from application code. A crash between the steps leaves search showing an outdated version of the post. Whose guarantee was violated?",
          options: [
            "PostgreSQL's: it should have notified the other stores",
            "Elasticsearch's: its consistency settings were too weak",
            "Yours: the combination is a new data system, and keeping its derived copies in sync is a guarantee your code must provide",
            "Nobody's: caches and indexes are allowed to be wrong",
          ],
          answer: 2,
          explain: "Each component did exactly what it promises. Only your application code promises that the cache and search index reflect the database. As the data-system designer, you are responsible for that promise. Option D is tempting because derived copies often lag, but users still see a wrong result. 'Eventually right' is a guarantee you must design on purpose, for example with change data capture (Chapters 11 and 12).",
        },
      ],
    },
    // ------------------------------------------------------------------
    {
      id: "reliability",
      title: "Faults are inevitable; failures are optional",
      kicker: "Reliability",
      concepts: ["reliability", "fault-vs-failure", "fault-tolerance", "chaos-engineering", "availability"],
      blocks: [
        { type: "callout", tone: "insight", title: "In plain words", html: `<p>Servers crash and people make mistakes, but users don't have to see an outage. Design the system to work around broken parts, and test that protection before you need it.</p>` },
        {
          type: "problem",
          html: `<p>Imagine a hypothetical team running a 200-server service with the goal "nothing ever breaks". They buy premium hardware, freeze changes over the holidays, and treat every incident as a lapse in vigilance. Then a disk dies on a holiday weekend. The failover script last ran 18 months ago, and it fails because a hostname has changed. A one-disk problem becomes a six-hour outage.</p>
<p>At this scale, prevention can't push faults to zero. Recovery code that never runs quietly rots. The team needs words that separate a broken part from the outage users see. Its goal should treat faults as routine while stopping them from spreading.</p>`,
        },
        {
          type: "idea",
          html: `<p>Faults are inevitable, so design for <strong>fault tolerance</strong>: stop broken parts from causing failures that users see. Inject faults on purpose to test that your defenses still work.</p>`,
        },
        {
          type: "text",
          html: `<p>Informally, a reliable system <strong>keeps working correctly even when things go wrong</strong>. For a typical application, users expect four things:</p>
<ul>
<li>it does what they expected it to do;</li>
<li>it tolerates their mistakes, and use in ways the designers didn't foresee;</li>
<li>its performance is good enough for their use case, at the expected load and data volume;</li>
<li>it prevents unauthorized access and abuse.</li>
</ul>
<p>That is broader than <strong>availability</strong>, the fraction of time a service is up. A service that is up but shows one user another user's photos, silently drops an upload, or leaks data is unreliable, however many nines its dashboard shows.</p>`,
        },
        {
          type: "diagram",
          title: "From fault to no failure",
          caption: "Fault tolerance covers everything between a fault and a failure. Notice the broken part, route around it, and use spare capacity to absorb its load. Break any link and the red path wins.",
          svg: `<svg viewBox="0 0 400 316" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="A fault is detected and contained so users are unaffected; if it is not detected or there is no spare capacity, it becomes a failure">
<defs>
<marker id="c1fc-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" style="fill: var(--viz-muted)"/></marker>
<marker id="c1fc-b" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" style="fill: var(--viz-bad)"/></marker>
</defs>
<rect x="48" y="12" width="180" height="52" rx="10" style="fill: var(--viz-bad-soft); stroke: var(--viz-bad); stroke-width: 1.5"/>
<text x="138" y="33" text-anchor="middle" font-size="13" font-weight="700">Fault</text>
<text x="138" y="51" text-anchor="middle" font-size="12">disk dies on server 6</text>
<line x1="138" y1="64" x2="138" y2="88" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1fc-a)"/>
<rect x="48" y="90" width="180" height="52" rx="10" style="fill: var(--viz-warn-soft); stroke: var(--viz-warn); stroke-width: 1.5"/>
<text x="138" y="111" text-anchor="middle" font-size="13" font-weight="700">Detect</text>
<text x="138" y="129" text-anchor="middle" font-size="12">health check fails</text>
<line x1="138" y1="142" x2="138" y2="166" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1fc-a)"/>
<rect x="48" y="168" width="180" height="60" rx="10" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="138" y="188" text-anchor="middle" font-size="13" font-weight="700">Contain</text>
<text x="138" y="205" text-anchor="middle" font-size="12">route around server 6;</text>
<text x="138" y="220" text-anchor="middle" font-size="12">spares absorb its load</text>
<line x1="138" y1="228" x2="138" y2="252" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1fc-a)"/>
<rect x="48" y="254" width="180" height="52" rx="10" style="fill: var(--viz-ok-soft); stroke: var(--viz-ok); stroke-width: 1.5"/>
<text x="138" y="275" text-anchor="middle" font-size="13" font-weight="700">No failure</text>
<text x="138" y="293" text-anchor="middle" font-size="12">users notice nothing</text>
<path d="M42 92 H34 V226 H42" style="fill: none; stroke: var(--viz-c1); stroke-width: 1.5"/>
<text x="24" y="159" text-anchor="middle" font-size="12" transform="rotate(-90 24 159)" style="fill: var(--viz-c1)">fault tolerance</text>
<path d="M228 116 H318 V164" style="fill: none; stroke: var(--viz-bad); stroke-width: 1.8; stroke-dasharray: 6 4" marker-end="url(#c1fc-b)"/>
<text x="318" y="92" text-anchor="middle" font-size="12" style="fill: var(--viz-bad)">not detected, or</text>
<text x="318" y="107" text-anchor="middle" font-size="12" style="fill: var(--viz-bad)">no spare capacity</text>
<rect x="248" y="168" width="140" height="60" rx="10" style="fill: var(--viz-bad-soft); stroke: var(--viz-bad); stroke-width: 2.5"/>
<text x="318" y="193" text-anchor="middle" font-size="13" font-weight="700">Failure</text>
<text x="318" y="211" text-anchor="middle" font-size="12">users see errors</text>
</svg>`,
        },
        {
          type: "text",
          html: `<h3>Faults versus failures</h3>
<p>A <strong>fault</strong> is one component deviating from its specification: a dead disk, a crashed process, a slow network link. A <strong>failure</strong> is the system as a whole no longer providing the service users need. Faults happen to parts; failures happen to users.</p>
<p>Systems that anticipate faults and cope with them are <strong>fault-tolerant</strong>, or resilient. The goal isn't zero faults, which is impossible. Instead, build machinery that keeps faults from turning into failures. Fault tolerance is always relative to specific faults: no system can handle everything. Surviving a black hole swallowing the Earth would need web hosting in space. Say what your design can handle, such as "loss of any one machine" or "loss of one availability zone", and what it can't.</p>
<p>A fault's probability never reaches zero. It is usually better to design to <em>tolerate</em> faults than to count on preventing them.</p>
<h3>Measuring availability: the nines</h3>
<p>The book doesn't use them, but interviewers will: availability targets are quoted in "nines", each a downtime budget.</p>`,
        },
        {
          type: "table",
          title: "The nines (beyond the book)",
          headers: ["Availability", "Downtime per year", "Downtime per month"],
          rows: [
            ["99% (two nines)", "≈ 3.65 days", "≈ 7.3 hours"],
            ["99.9% (three nines)", "≈ 8.77 hours", "≈ 43.8 minutes"],
            ["99.95%", "≈ 4.38 hours", "≈ 21.9 minutes"],
            ["99.99% (four nines)", "≈ 52.6 minutes", "≈ 4.4 minutes"],
            ["99.999% (five nines)", "≈ 5.26 minutes", "≈ 26 seconds"],
          ],
          note: "Year = 365.25 days; month = one twelfth of that. Each extra nine divides the downtime budget by ten.",
        },
        {
          type: "text",
          html: `<p>Where does downtime come from? A standard approximation from reliability engineering (not from the book) is</p>
<span class="formula">availability ≈ MTTF / (MTTF + MTTR)</span>
<p>where <strong>MTTF</strong> is the mean time to failure and <strong>MTTR</strong> the mean time to recover. Only the ratio MTTR / MTTF matters. Halving recovery time buys exactly as much as halving how often things break. Suppose a service fails about once a month (730 hours) and takes an hour to recover. It is at about 99.86%. Cut recovery to six minutes and it reaches about 99.99%, without breaking any less often. Fast detection, automatic failover and quick rollback are reliability features. Each cuts the time users spend waiting for service to return.</p>
<h3>Composing availability</h3>
<p>Here is another piece of arithmetic that goes beyond the book. If a request needs <em>all</em> of k dependencies, its availability is at best their product. Five dependencies at 99.9% give 0.999<sup>5</sup> ≈ 99.5%. That is about 44 hours of downtime a year, five times worse than any single part. If <em>any one</em> of several replicas will do, the service is down only when all are down. Two replicas at 99% then give 1 − 0.01 × 0.01 = 99.99%.</p>
<p>That second formula assumes the replicas fail <strong>independently</strong>. Both might run the same buggy release or get the same bad config. Then they fail together, and you're back near 99%. Treat the formula as an upper bound, never a promise. The next section shows which kinds of faults are independent and which are not.</p>`,
        },
        {
          type: "diagram",
          title: "Dependencies multiply; redundancy helps only if independent",
          caption: "Top: a request that needs all three services fails whenever any one of them is down. Bottom: two replicas are both down only 0.01% of the time, but only if nothing makes them fail together.",
          svg: `<svg viewBox="0 0 400 268" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Serial dependencies multiply availability to about 99.7 percent; two independent 99 percent replicas give 99.99 percent">
<defs>
<marker id="c1av-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" style="fill: var(--viz-muted)"/></marker>
</defs>
<text x="16" y="20" font-size="13" font-weight="700">Needs all (serial)</text>
<rect x="16" y="32" width="72" height="44" rx="8" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="52" y="50" text-anchor="middle" font-size="12" font-weight="700">DB</text>
<text x="52" y="67" text-anchor="middle" font-size="12">99.9%</text>
<line x1="88" y1="54" x2="110" y2="54" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1av-a)"/>
<rect x="112" y="32" width="72" height="44" rx="8" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="148" y="50" text-anchor="middle" font-size="12" font-weight="700">Cache</text>
<text x="148" y="67" text-anchor="middle" font-size="12">99.9%</text>
<line x1="184" y1="54" x2="206" y2="54" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1av-a)"/>
<rect x="208" y="32" width="72" height="44" rx="8" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="244" y="50" text-anchor="middle" font-size="12" font-weight="700">Auth</text>
<text x="244" y="67" text-anchor="middle" font-size="12">99.9%</text>
<line x1="280" y1="54" x2="298" y2="54" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1av-a)"/>
<rect x="300" y="36" width="88" height="36" rx="18" style="fill: var(--viz-warn-soft); stroke: var(--viz-warn); stroke-width: 1.5"/>
<text x="344" y="59" text-anchor="middle" font-size="13" font-weight="700">≈ 99.7%</text>
<text x="16" y="98" font-size="12" style="fill: var(--viz-muted)">0.999 × 0.999 × 0.999: dependencies multiply</text>
<line x1="16" y1="114" x2="384" y2="114" style="stroke: var(--viz-line); stroke-width: 1; fill: none"/>
<text x="16" y="140" font-size="13" font-weight="700">Needs any (redundant)</text>
<line x1="16" y1="198" x2="58" y2="198" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none"/>
<circle cx="60" cy="198" r="3.5" style="fill: var(--viz-muted); stroke: none"/>
<path d="M60 198 L94 171 M60 198 L94 225" style="fill: none; stroke: var(--viz-muted); stroke-width: 1.5"/>
<rect x="96" y="154" width="120" height="34" rx="8" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="156" y="176" text-anchor="middle" font-size="12" font-weight="700">Replica A · 99%</text>
<rect x="96" y="208" width="120" height="34" rx="8" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="156" y="230" text-anchor="middle" font-size="12" font-weight="700">Replica B · 99%</text>
<path d="M216 171 L248 198 M216 225 L248 198" style="fill: none; stroke: var(--viz-muted); stroke-width: 1.5"/>
<line x1="248" y1="198" x2="262" y2="198" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1av-a)"/>
<rect x="264" y="178" width="124" height="40" rx="20" style="fill: var(--viz-ok-soft); stroke: var(--viz-ok); stroke-width: 1.5"/>
<text x="326" y="195" text-anchor="middle" font-size="13" font-weight="700">99.99%</text>
<text x="326" y="211" text-anchor="middle" font-size="12">if independent</text>
<text x="200" y="262" text-anchor="middle" font-size="12" font-weight="600" style="fill: var(--viz-bad)">same bug or config on both → back to ≈ 99%</text>
</svg>`,
        },
        {
          type: "callout",
          tone: "insight",
          title: "Tolerate rather than prevent, except for security",
          html: `<p>For faults you can recover from, such as a dead disk or a crashed process, tolerance beats betting on prevention. Security is the main exception. If an attacker has read your users' data, no failover undoes it. For security faults, prevention has to come first. This chapter, like most of the book, is about the curable kind.</p>`,
        },
        {
          type: "text",
          html: `<h3>Break things on purpose</h3>
<p>Here is a counterintuitive practice: deliberately <strong>raise</strong> the rate of faults. For example, kill random processes without warning. Many serious bugs are really poor error handling. Think of the "replica unreachable" code path that last ran in a test years ago. Injecting faults continuously keeps that machinery exercised. You find it broken on a Tuesday afternoon, not during a real outage. This is now called <strong>chaos engineering</strong>, and Netflix's Chaos Monkey is the classic example.</p>
<h3>Does reliability matter for ordinary apps?</h3>
<p>It isn't only for nuclear plants and air traffic control. Bugs in business software cost productivity. Wrongly reported figures also bring legal risk, and e-commerce outages cost revenue and reputation. Even a seemingly unimportant app has a responsibility to users. Think of the parent whose children's photos all live in it.</p>
<p>Sometimes cutting reliability is right, as for a prototype in an unproven market or a service with very thin margins. Make that choice deliberately rather than discovering it in a postmortem.</p>`,
        },
        {
          type: "realworld",
          items: [
            {
              org: "Netflix",
              title: "Chaos Monkey and friends",
              year: "2010–2012",
              tag: "chaos",
              html: `<p>Netflix built Chaos Monkey to terminate production instances at random during business hours. Every service had to survive instance loss. Netflix first described it in a December 2010 blog post, "5 Lessons We've Learned Using AWS". The 2011 "Simian Army" post expanded on it, and Netflix open-sourced it in 2012. A sibling, Chaos Kong, simulates losing an entire AWS region.</p>`,
            },
            {
              org: "Google",
              title: "Disaster Recovery Testing (DiRT)",
              year: "2012",
              tag: "game days",
              html: `<p>Google runs company-wide DiRT exercises that deliberately break systems and processes to check that recovery works, as described in the ACM Queue article "Weathering the Unexpected" (2012).</p>`,
            },
            {
              org: "Equifax",
              title: "The fault you can't tolerate",
              year: "2017",
              tag: "security",
              html: `<p>Attackers exploited an unpatched Apache Struts vulnerability (CVE-2017-5638) and obtained personal data on roughly 147 million people. No amount of failover reverses a breach, which is why security calls for prevention.</p>`,
            },
          ],
        },
        {
          type: "tradeoffs",
          title: "The price of reliability",
          prosLabel: "What fault tolerance buys",
          consLabel: "What it costs",
          pros: [
            "Faults stay invisible to users. A dead disk or crashed node costs no revenue, data or trust.",
            "Routine operations become non-events: rolling upgrades, machine replacements and failovers.",
            "Recovery paths stay tested because you exercise them all the time.",
          ],
          cons: [
            "Spare capacity and redundant hardware cost money and sit idle most of the time.",
            "Retries, failover logic and fault-injection tooling are code you must write, test and maintain.",
            "Every recovery mechanism is a new place for bugs. A failover that fires wrongly can cause the outage it was meant to prevent.",
            "For a prototype or a very thin-margin service, consciously accepting lower reliability can be the right business call.",
          ],
        },
        {
          type: "callout",
          tone: "modern",
          html: `<p>Fault injection grew from Netflix tooling into a discipline. The <em>Principles of Chaos Engineering</em> manifesto (mid-2010s) framed it as experiments. Define steady state, form a hypothesis and inject real-world faults. Then look for a difference. Cloud providers now sell fault injection as a managed service. AWS Fault Injection Simulator launched in 2021 and was renamed AWS Fault Injection Service.</p>
<p>Site Reliability Engineering practice also turned "how reliable should we be?" into an explicit number. A <strong>service level objective</strong> might require 99.9% of requests to succeed over 30 days. That leaves an <strong>error budget</strong> of 0.1%. While budget remains, teams ship quickly. Once it's spent, they slow down and invest in reliability.</p>`,
        },
        {
          type: "callout",
          tone: "interview",
          html: `<p>"How would you make this reliable?" Interviewers want to hear how you would handle specific faults; "add replicas" isn't enough.</p>
<p>A good answer goes like this: "We tolerate the loss of any single machine and any one availability zone. We don't survive a region outage." For each fault, say how replication, health checks and automatic failover help. Give a recovery target like "failover within 30 seconds" and say how fault-injection tests and game days check it.</p>
<p>Two details show you understand the trade-off: faster recovery counts as much as fewer failures, and the redundancy math assumes independent faults.</p>`,
        },
        {
          type: "quiz",
          q: "One of 12 app servers crashes. The load balancer routes around it within seconds and no user request fails. How should you describe this event?",
          options: [
            "A failure that was quickly fixed",
            "A fault that the system tolerated, so no failure occurred",
            "Neither: a crash isn't a fault if the server restarts",
            "Both a fault and a failure, because a component stopped working",
          ],
          answer: 1,
          explain: "A fault is a component deviating from its spec, such as the crashed server. A failure is the system as a whole not providing its service to users. Fault tolerance kept the first from becoming the second, using the load balancer and spare capacity. Option D is tempting, but it mixes up the component level and the system level. A stopped component is a fault. It only becomes a failure if users lose service.",
        },
      ],
    },
    // ------------------------------------------------------------------
    {
      id: "fault-types",
      title: "Three kinds of faults, and why redundancy fixes only one",
      kicker: "Reliability",
      concepts: ["hardware-software-human-faults", "mttf", "correlated-faults", "cascading-failure", "rolling-upgrade"],
      blocks: [
        { type: "callout", tone: "insight", title: "In plain words", html: `<p>A dead disk usually affects one machine, but a bug or bad setting can stop every copy at once. Spare machines help when one dies, while testing, rolling out changes in steps and undoing bad changes quickly help when many could fail together.</p>` },
        {
          type: "problem",
          html: `<p>For decades, teams bought reliability: RAID, dual power supplies, a diesel generator in the basement. That works against hardware faults that are rare and unrelated. Then fleets grew until "rare per disk" became "daily per cluster". Cloud VMs also started vanishing without warning.</p>
<p>Worse, many outages aren't hardware at all. Every replica might run the same buggy kernel, or receive the same bad config. Then a fourth identical replica doesn't help in the slightest. Each class of fault needs its own defense.</p>`,
        },
        {
          type: "idea",
          html: `<p>Redundancy defeats <strong>independent</strong> hardware faults. When software bugs or human changes cause <strong>correlated</strong> faults, several copies can break together. Those faults need different defenses: isolation, restarts, testing, staged rollouts, fast rollback and monitoring.</p>`,
        },
        {
          type: "text",
          html: `<h3>Hardware faults: rare per part, routine per fleet</h3>
<p>Disks crash, RAM goes bad and the power grid blacks out. Someone might unplug the wrong network cable. Each event is rare for one component, but a data center has a great many components. Hard disks have a <strong>mean time to failure (MTTF)</strong> of roughly 10 to 50 years. That sounds reassuring until you multiply:</p>
<span class="formula">expected failures per day ≈ N / (MTTF in years × 365)</span>
<p>Take 10,000 disks with an MTTF of 30 years. That's 10,000 / 10,950 ≈ 0.9 failures a day. At 10 years, it is about 2.7; at 50 years, 0.55. In a cluster this size, a dead disk is a daily event, not an emergency. Reliability per component is the wrong way to look at a whole fleet.</p>`,
        },
        {
          type: "diagram",
          title: "One disk versus ten thousand",
          caption: "This is an illustrative year for a 10,000-disk cluster, randomly generated at 0.91 failures per day. It has 329 dead disks and only about 4 days in 10 without one. Nobody should be paged for a single dead disk. The system has to absorb it.",
          svg: `<svg viewBox="0 0 400 340" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="One disk fails about once in 30 years, but a 10,000-disk cluster sees a failure on most days of the year">
<path d="M20 18 v24 a12 4 0 0 0 24 0 v-24" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<ellipse cx="32" cy="18" rx="12" ry="4" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="56" y="27" font-size="13" font-weight="700">1 disk: MTTF ≈ 30 years</text>
<text x="56" y="45" font-size="12" style="fill: var(--viz-muted)">about one failure in 30 years</text>
<text x="38" y="80" font-size="12"><tspan font-weight="700">10,000 disks</tspan> · an illustrative year, 1 square = 1 day</text>
<path d="M51 92h11v11h-11zM181 92h11v11h-11zM194 92h11v11h-11zM207 92h11v11h-11zM259 92h11v11h-11zM285 92h11v11h-11zM90 105h11v11h-11zM116 105h11v11h-11zM129 105h11v11h-11zM181 105h11v11h-11zM220 105h11v11h-11zM233 105h11v11h-11zM259 105h11v11h-11zM324 105h11v11h-11zM337 105h11v11h-11zM51 118h11v11h-11zM64 118h11v11h-11zM90 118h11v11h-11zM181 118h11v11h-11zM220 118h11v11h-11zM233 118h11v11h-11zM259 118h11v11h-11zM272 118h11v11h-11zM285 118h11v11h-11zM337 118h11v11h-11zM90 131h11v11h-11zM103 131h11v11h-11zM116 131h11v11h-11zM129 131h11v11h-11zM155 131h11v11h-11zM181 131h11v11h-11zM194 131h11v11h-11zM259 131h11v11h-11zM285 131h11v11h-11zM298 131h11v11h-11zM324 131h11v11h-11zM38 144h11v11h-11zM51 144h11v11h-11zM103 144h11v11h-11zM142 144h11v11h-11zM155 144h11v11h-11zM246 144h11v11h-11zM259 144h11v11h-11zM311 144h11v11h-11zM337 144h11v11h-11zM64 157h11v11h-11zM103 157h11v11h-11zM116 157h11v11h-11zM129 157h11v11h-11zM168 157h11v11h-11zM194 157h11v11h-11zM220 157h11v11h-11zM259 157h11v11h-11zM298 157h11v11h-11zM350 157h11v11h-11zM38 170h11v11h-11zM64 170h11v11h-11zM77 170h11v11h-11zM90 170h11v11h-11zM129 170h11v11h-11zM142 170h11v11h-11zM168 170h11v11h-11zM181 170h11v11h-11zM207 170h11v11h-11zM285 170h11v11h-11zM298 170h11v11h-11zM64 183h11v11h-11zM90 183h11v11h-11zM129 183h11v11h-11zM168 183h11v11h-11zM207 183h11v11h-11zM220 183h11v11h-11zM246 183h11v11h-11zM259 183h11v11h-11zM311 183h11v11h-11zM337 183h11v11h-11zM38 196h11v11h-11zM51 196h11v11h-11zM64 196h11v11h-11zM77 196h11v11h-11zM129 196h11v11h-11zM194 196h11v11h-11zM233 196h11v11h-11zM311 196h11v11h-11zM324 196h11v11h-11zM51 209h11v11h-11zM64 209h11v11h-11zM77 209h11v11h-11zM90 209h11v11h-11zM129 209h11v11h-11zM181 209h11v11h-11zM207 209h11v11h-11zM259 209h11v11h-11zM272 209h11v11h-11zM285 209h11v11h-11zM324 209h11v11h-11zM337 209h11v11h-11zM77 222h11v11h-11zM90 222h11v11h-11zM116 222h11v11h-11zM142 222h11v11h-11zM155 222h11v11h-11zM207 222h11v11h-11zM259 222h11v11h-11zM311 222h11v11h-11zM324 222h11v11h-11zM64 235h11v11h-11zM77 235h11v11h-11zM103 235h11v11h-11zM181 235h11v11h-11zM233 235h11v11h-11zM272 235h11v11h-11zM337 235h11v11h-11zM350 235h11v11h-11zM64 248h11v11h-11zM103 248h11v11h-11zM129 248h11v11h-11zM155 248h11v11h-11zM194 248h11v11h-11zM233 248h11v11h-11zM259 248h11v11h-11zM285 248h11v11h-11zM337 248h11v11h-11zM38 261h11v11h-11zM103 261h11v11h-11zM129 261h11v11h-11zM142 261h11v11h-11zM259 261h11v11h-11zM272 261h11v11h-11zM285 261h11v11h-11zM324 261h11v11h-11zM350 261h11v11h-11zM51 274h11v11h-11zM64 274h11v11h-11zM77 274h11v11h-11zM103 274h11v11h-11zM129 274h11v11h-11zM142 274h11v11h-11zM155 274h11v11h-11z" style="fill: var(--viz-grid); stroke: var(--viz-line); stroke-width: 0.6"/>
<path d="M38 92h11v11h-11zM77 92h11v11h-11zM90 92h11v11h-11zM103 92h11v11h-11zM116 92h11v11h-11zM129 92h11v11h-11zM142 92h11v11h-11zM155 92h11v11h-11zM168 92h11v11h-11zM233 92h11v11h-11zM246 92h11v11h-11zM272 92h11v11h-11zM311 92h11v11h-11zM337 92h11v11h-11zM38 105h11v11h-11zM64 105h11v11h-11zM142 105h11v11h-11zM155 105h11v11h-11zM207 105h11v11h-11zM246 105h11v11h-11zM272 105h11v11h-11zM285 105h11v11h-11zM298 105h11v11h-11zM350 105h11v11h-11zM77 118h11v11h-11zM129 118h11v11h-11zM155 118h11v11h-11zM168 118h11v11h-11zM194 118h11v11h-11zM207 118h11v11h-11zM298 118h11v11h-11zM311 118h11v11h-11zM324 118h11v11h-11zM38 131h11v11h-11zM51 131h11v11h-11zM64 131h11v11h-11zM142 131h11v11h-11zM168 131h11v11h-11zM220 131h11v11h-11zM233 131h11v11h-11zM272 131h11v11h-11zM337 131h11v11h-11zM350 131h11v11h-11zM64 144h11v11h-11zM77 144h11v11h-11zM90 144h11v11h-11zM129 144h11v11h-11zM194 144h11v11h-11zM207 144h11v11h-11zM220 144h11v11h-11zM272 144h11v11h-11zM285 144h11v11h-11zM298 144h11v11h-11zM324 144h11v11h-11zM350 144h11v11h-11zM38 157h11v11h-11zM77 157h11v11h-11zM142 157h11v11h-11zM155 157h11v11h-11zM207 157h11v11h-11zM233 157h11v11h-11zM246 157h11v11h-11zM285 157h11v11h-11zM311 157h11v11h-11zM51 170h11v11h-11zM103 170h11v11h-11zM116 170h11v11h-11zM194 170h11v11h-11zM220 170h11v11h-11zM233 170h11v11h-11zM246 170h11v11h-11zM259 170h11v11h-11zM311 170h11v11h-11zM324 170h11v11h-11zM337 170h11v11h-11zM350 170h11v11h-11zM38 183h11v11h-11zM51 183h11v11h-11zM77 183h11v11h-11zM116 183h11v11h-11zM142 183h11v11h-11zM194 183h11v11h-11zM272 183h11v11h-11zM285 183h11v11h-11zM298 183h11v11h-11zM324 183h11v11h-11zM90 196h11v11h-11zM116 196h11v11h-11zM142 196h11v11h-11zM155 196h11v11h-11zM181 196h11v11h-11zM220 196h11v11h-11zM246 196h11v11h-11zM259 196h11v11h-11zM272 196h11v11h-11zM285 196h11v11h-11zM298 196h11v11h-11zM337 196h11v11h-11zM38 209h11v11h-11zM116 209h11v11h-11zM142 209h11v11h-11zM168 209h11v11h-11zM311 209h11v11h-11zM64 222h11v11h-11zM103 222h11v11h-11zM129 222h11v11h-11zM220 222h11v11h-11zM233 222h11v11h-11zM246 222h11v11h-11zM285 222h11v11h-11zM337 222h11v11h-11zM350 222h11v11h-11zM38 235h11v11h-11zM51 235h11v11h-11zM90 235h11v11h-11zM116 235h11v11h-11zM142 235h11v11h-11zM155 235h11v11h-11zM194 235h11v11h-11zM220 235h11v11h-11zM246 235h11v11h-11zM285 235h11v11h-11zM324 235h11v11h-11zM38 248h11v11h-11zM51 248h11v11h-11zM90 248h11v11h-11zM168 248h11v11h-11zM207 248h11v11h-11zM246 248h11v11h-11zM272 248h11v11h-11zM311 248h11v11h-11zM350 248h11v11h-11zM64 261h11v11h-11zM116 261h11v11h-11zM168 261h11v11h-11zM194 261h11v11h-11zM220 261h11v11h-11zM233 261h11v11h-11zM246 261h11v11h-11zM298 261h11v11h-11zM194 274h11v11h-11zM220 274h11v11h-11z" style="fill: var(--viz-bad-soft); stroke: var(--viz-bad); stroke-width: 0.8"/>
<path d="M64 92h11v11h-11zM220 92h11v11h-11zM298 92h11v11h-11zM324 92h11v11h-11zM350 92h11v11h-11zM51 105h11v11h-11zM77 105h11v11h-11zM103 105h11v11h-11zM168 105h11v11h-11zM194 105h11v11h-11zM311 105h11v11h-11zM38 118h11v11h-11zM103 118h11v11h-11zM116 118h11v11h-11zM142 118h11v11h-11zM246 118h11v11h-11zM350 118h11v11h-11zM77 131h11v11h-11zM207 131h11v11h-11zM246 131h11v11h-11zM311 131h11v11h-11zM116 144h11v11h-11zM168 144h11v11h-11zM181 144h11v11h-11zM233 144h11v11h-11zM51 157h11v11h-11zM90 157h11v11h-11zM181 157h11v11h-11zM272 157h11v11h-11zM324 157h11v11h-11zM337 157h11v11h-11zM155 170h11v11h-11zM272 170h11v11h-11zM103 183h11v11h-11zM155 183h11v11h-11zM181 183h11v11h-11zM233 183h11v11h-11zM350 183h11v11h-11zM103 196h11v11h-11zM168 196h11v11h-11zM207 196h11v11h-11zM350 196h11v11h-11zM103 209h11v11h-11zM155 209h11v11h-11zM194 209h11v11h-11zM220 209h11v11h-11zM233 209h11v11h-11zM246 209h11v11h-11zM298 209h11v11h-11zM350 209h11v11h-11zM38 222h11v11h-11zM51 222h11v11h-11zM168 222h11v11h-11zM181 222h11v11h-11zM194 222h11v11h-11zM272 222h11v11h-11zM298 222h11v11h-11zM129 235h11v11h-11zM168 235h11v11h-11zM207 235h11v11h-11zM259 235h11v11h-11zM298 235h11v11h-11zM311 235h11v11h-11zM77 248h11v11h-11zM116 248h11v11h-11zM142 248h11v11h-11zM181 248h11v11h-11zM220 248h11v11h-11zM298 248h11v11h-11zM324 248h11v11h-11zM51 261h11v11h-11zM77 261h11v11h-11zM90 261h11v11h-11zM155 261h11v11h-11zM181 261h11v11h-11zM207 261h11v11h-11zM311 261h11v11h-11zM337 261h11v11h-11zM38 274h11v11h-11zM90 274h11v11h-11zM116 274h11v11h-11zM168 274h11v11h-11zM181 274h11v11h-11zM207 274h11v11h-11z" style="fill: var(--viz-bad); stroke: var(--viz-bad); stroke-width: 0.8"/>
<rect x="38" y="295" width="11" height="11" style="fill: var(--viz-grid); stroke: var(--viz-line); stroke-width: 0.6"/>
<text x="54" y="305" font-size="12">none: 139 days</text>
<rect x="156" y="295" width="11" height="11" style="fill: var(--viz-bad-soft); stroke: var(--viz-bad); stroke-width: 0.8"/>
<text x="172" y="305" font-size="12">one: 142 days</text>
<rect x="268" y="295" width="11" height="11" style="fill: var(--viz-bad); stroke: var(--viz-bad); stroke-width: 0.8"/>
<text x="284" y="305" font-size="12">2 to 4: 84 days</text>
<text x="200" y="330" text-anchor="middle" font-size="12" font-weight="600">failures/day ≈ N / (MTTF × 365) = 10,000 / 10,950 ≈ 0.9</text>
</svg>`,
        },
        {
          type: "text",
          html: `<p>The first response was <strong>hardware redundancy</strong>: RAID, dual power supplies, hot-swappable CPUs, batteries and diesel generators. That was enough while losing a whole machine was rare. Restoring a backup onto a new machine was fast enough for most applications. Only applications needing very high availability kept copies on several machines.</p>
<p>Two things changed. Data volumes and computing demands grew, so more applications run on many machines. Hardware faults grew in proportion. Cloud platforms such as AWS also routinely lose virtual machine instances without warning. They favor flexibility and elasticity over single-machine reliability. So systems increasingly tolerate the loss of whole machines in software. This can replace hardware redundancy or add to it.</p>
<p>There is a bonus. If a system survives losing a machine, it can be patched one node at a time with no downtime. This is a <strong>rolling upgrade</strong>. A single-server system must schedule an outage. Rolling upgrades need old and new versions to read each other's data; see Chapter 4.</p>
<p>Hardware faults are mostly <strong>independent</strong>: one disk dying doesn't make its neighbor die. There are weak correlations, such as a shared rack's heat and power. A bad manufacturing batch or common firmware can link failures too. Still, faults mostly arrive one at a time. That independence is why redundancy works.</p>
<h3>Software faults: one bug, every replica</h3>
<p>Software errors are <strong>systematic</strong>: the same code runs on every node. A bug that hits one node tends to hit them all at once. Because these faults are correlated, they cause far more system failures than hardware faults. Typical examples:</p>
<ul>
<li>a bug that brings down every server instance when one particular input or event arrives. On June 30, 2012, a leap second triggered a Linux kernel bug. Many Java and MySQL processes entered a CPU-burning livelock at the same moment.</li>
<li>a runaway process that exhausts a shared resource: CPU, memory, disk space or network bandwidth.</li>
<li>a dependency that slows down, stops responding or returns corrupted responses.</li>
<li><strong>cascading failures</strong>, where a small fault in one component triggers a fault in another, which triggers more.</li>
</ul>
<p>Such bugs can sleep for years until unusual circumstances wake them. The code assumed something about its environment that was true until it wasn't, such as "a minute has 60 seconds".</p>
<p>A cascade typically unfolds like this. A dependency slows down, so each request holds a thread and a connection longer. The shared pool fills, and unrelated requests queue behind the slow ones. Callers time out and retry, which multiplies load on the struggling tier. When health checks fail, the system removes capacity. The remaining servers take on the extra load until they fail too. Standard defenses start with timeouts on every remote call and bounded retries with exponential backoff and jitter. Add circuit breakers with a fallback, separate pools per dependency (bulkheads), and load shedding. Chapter 8 goes deeper.</p>
<p>There's no quick fix, but many small things help. Think hard about assumptions and interactions. Test thoroughly, isolate processes, and let processes crash and restart. Monitor behavior in production. Add <strong>self-checks</strong> wherever the system promises something. A message queue can verify that messages out equal messages in, then alert on any mismatch.</p>`,
        },
        {
          type: "text",
          html: `<h3>Human errors: a leading cause of outages</h3>
<p>People design, build and operate these systems, and even careful people make mistakes. In 2003, Oppenheimer and colleagues studied three large internet services. They found that operators' configuration errors were the leading cause of outages. Hardware faults in servers or networks played a role in only 10–25% of them. The book's defenses:</p>
<ul>
<li><strong>Minimize opportunities for error.</strong> Use well-designed abstractions, APIs and admin interfaces that make the right thing easy. Don't make them so restrictive that people work around them.</li>
<li><strong>Decouple where mistakes are made from where they cause failures.</strong> Provide full-featured sandboxes with real data, where people can experiment safely.</li>
<li><strong>Test thoroughly at every level.</strong> Cover unit tests, whole-system integration and manual tests. Automate the rare corner cases.</li>
<li><strong>Make recovery quick and easy.</strong> Support fast config rollback and gradual code rollouts, so a bug hits few users. Provide tools to recompute data if an old computation was wrong.</li>
<li><strong>Monitor in detail.</strong> Use performance metrics and error rates, called telemetry, to warn early and check assumptions.</li>
<li><strong>Practice good management and training.</strong></li>
</ul>
<p>Beyond the book, modern incident culture treats "human error" as a symptom of system design. That is why teams use blameless postmortems. Many of the best-known recent outages share one shape: a change pushed too widely, too fast.</p>`,
        },
        {
          type: "diagram",
          title: "Why redundancy beats only one class of fault",
          caption: "Three replicas survive a dead disk because the other two are unaffected. A shared bug, or a config pushed everywhere, hits all three at once. Against correlated faults the defense is limiting the blast radius, for example with a canary.",
          svg: `<svg viewBox="0 0 400 292" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="A hardware fault takes out one of three replicas; a software bug or a config pushed to all takes out all three; a canary limits it to one">
<line x1="134" y1="8" x2="134" y2="184" style="stroke: var(--viz-grid); stroke-width: 1.5; fill: none"/>
<line x1="266" y1="8" x2="266" y2="286" style="stroke: var(--viz-grid); stroke-width: 1.5; fill: none"/>
<line x1="8" y1="192" x2="392" y2="192" style="stroke: var(--viz-grid); stroke-width: 1.5; fill: none"/>
<text x="68" y="22" text-anchor="middle" font-size="13" font-weight="700">Hardware</text>
<text x="200" y="22" text-anchor="middle" font-size="13" font-weight="700">Software</text>
<text x="332" y="22" text-anchor="middle" font-size="13" font-weight="700">Human</text>
<text x="68" y="46" text-anchor="middle" font-size="12" style="fill: var(--viz-muted)">one disk dies</text>
<text x="200" y="46" text-anchor="middle" font-size="12" style="fill: var(--viz-muted)">same bug on all</text>
<text x="332" y="46" text-anchor="middle" font-size="12" style="fill: var(--viz-muted)">config pushed to all</text>
<path d="M68 54 L34 80" style="fill: none; stroke: var(--viz-bad); stroke-width: 1.5"/>
<path d="M200 54 L166 80 M200 54 L200 80 M200 54 L234 80" style="fill: none; stroke: var(--viz-bad); stroke-width: 1.5"/>
<path d="M332 54 L298 80 M332 54 L332 80 M332 54 L366 80" style="fill: none; stroke: var(--viz-bad); stroke-width: 1.5"/>
<circle cx="32" cy="96" r="15" style="fill: var(--viz-bad-soft); stroke: var(--viz-bad); stroke-width: 2"/>
<circle cx="68" cy="96" r="15" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<circle cx="104" cy="96" r="15" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<circle cx="164" cy="96" r="15" style="fill: var(--viz-bad-soft); stroke: var(--viz-bad); stroke-width: 2"/>
<circle cx="200" cy="96" r="15" style="fill: var(--viz-bad-soft); stroke: var(--viz-bad); stroke-width: 2"/>
<circle cx="236" cy="96" r="15" style="fill: var(--viz-bad-soft); stroke: var(--viz-bad); stroke-width: 2"/>
<circle cx="296" cy="96" r="15" style="fill: var(--viz-bad-soft); stroke: var(--viz-bad); stroke-width: 2"/>
<circle cx="332" cy="96" r="15" style="fill: var(--viz-bad-soft); stroke: var(--viz-bad); stroke-width: 2"/>
<circle cx="368" cy="96" r="15" style="fill: var(--viz-bad-soft); stroke: var(--viz-bad); stroke-width: 2"/>
<g font-size="12" font-weight="700" text-anchor="middle">
<text x="32" y="100">R1</text><text x="68" y="100">R2</text><text x="104" y="100">R3</text>
<text x="164" y="100">R1</text><text x="200" y="100">R2</text><text x="236" y="100">R3</text>
<text x="296" y="100">R1</text><text x="332" y="100">R2</text><text x="368" y="100">R3</text>
</g>
<text x="68" y="136" text-anchor="middle" font-size="12" font-weight="700" style="fill: var(--viz-ok)">2 of 3 up: fine</text>
<text x="200" y="136" text-anchor="middle" font-size="12" font-weight="700" style="fill: var(--viz-bad)">0 of 3 up: outage</text>
<text x="332" y="136" text-anchor="middle" font-size="12" font-weight="700" style="fill: var(--viz-bad)">0 of 3 up: outage</text>
<text x="68" y="158" text-anchor="middle" font-size="12">independent:</text>
<text x="68" y="174" text-anchor="middle" font-size="12">redundancy works</text>
<text x="200" y="158" text-anchor="middle" font-size="12">correlated:</text>
<text x="200" y="174" text-anchor="middle" font-size="12">one bug, all nodes</text>
<text x="332" y="158" text-anchor="middle" font-size="12">correlated:</text>
<text x="332" y="174" text-anchor="middle" font-size="12">one push, all nodes</text>
<text x="16" y="220" font-size="12">Redundancy only helps against</text>
<text x="16" y="237" font-size="12">independent faults. For correlated</text>
<text x="16" y="254" font-size="12">ones, shrink the blast radius:</text>
<text x="16" y="271" font-size="12" font-weight="700">roll out to one node first →</text>
<text x="332" y="212" text-anchor="middle" font-size="12" style="fill: var(--viz-muted)">with a canary</text>
<path d="M332 218 L300 238" style="fill: none; stroke: var(--viz-warn); stroke-width: 1.5"/>
<circle cx="298" cy="252" r="13" style="fill: var(--viz-warn-soft); stroke: var(--viz-warn); stroke-width: 2"/>
<circle cx="332" cy="252" r="13" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<circle cx="366" cy="252" r="13" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<g font-size="12" font-weight="700" text-anchor="middle">
<text x="298" y="256">R1</text><text x="332" y="256">R2</text><text x="366" y="256">R3</text>
</g>
<text x="332" y="284" text-anchor="middle" font-size="12" font-weight="700" style="fill: var(--viz-ok)">contained: 1 of 3</text>
</svg>`,
        },
        {
          type: "text",
          html: `<p>The fault lab below puts all three classes on one small service. Eight identical app servers sit behind a load balancer, and the load needs five of them. Inject a fault, toggle defenses, and watch the 60-minute strip. It marks each minute healthy, degraded or down. The timings are illustrative model parameters, not measurements.</p>`,
        },
        {
          type: "viz",
          id: "ch1/fault-lab",
          title: "Fault lab: when faults become failures",
          caption: "Try Kill a server a few times. Then try Leap-second bug with the watchdog off and on. Next, try Push bad config with All at once versus Canary plus auto-rollback. Notice that lowering the load gives you more spare servers. That absorbs dead machines, but does nothing against the bad config. Spare servers also do nothing against the leap-second bug until a reboot brings them back.",
        },
        {
          type: "text",
          html: `<p>What the lab shows:</p>
<ul>
<li><strong>Dead server.</strong> Requests sent to it fail only during the two minutes before the health check removes it. After that, users notice nothing as long as the survivors have headroom. Kill too many and even healthy servers fail requests from overload.</li>
<li><strong>Leap-second bug.</strong> Spare capacity is useless when every server hangs at once. The watchdog shortens the outage by rebooting stuck servers promptly. Without it, you wait about 15 minutes for an operator.</li>
<li><strong>Bad config.</strong> This is the sneakiest one. Servers stay up and pass liveness checks while failing every request. A canary on its own only slows the damage because nothing is watching it, so the rollout carries on. A canary plus automatic rollback limits it to one server for about three minutes.</li>
</ul>`,
        },
        {
          type: "table",
          title: "Three classes of fault",
          headers: ["Fault class", "Typical examples", "Correlated?", "Primary defenses"],
          rows: [
            [`<span style="white-space:nowrap">Hardware</span>`, "Disk crash, bad RAM, power outage, unplugged cable, cloud VM vanishing", "Mostly independent (weak links: shared rack, batch, firmware)", "Redundancy (RAID, replicas), tolerating machine loss in software, spare capacity, automated replacement"],
            [`<span style="white-space:nowrap">Software</span>`, "Leap-second kernel bug, runaway process, slow or corrupting dependency, cascading failure", "Highly correlated: the same code runs everywhere", "Testing, process isolation, crash-and-restart, timeouts, backoff and circuit breakers, self-checks, monitoring"],
            [`<span style="white-space:nowrap">Human</span>`, "Bad config push, mistyped command, broken deploy", "Correlated across the rollout's scope", "Well-designed interfaces, sandboxes, staged rollouts, fast rollback, monitoring, training"],
          ],
        },
        {
          type: "realworld",
          items: [
            {
              org: "Google",
              title: "A new cluster's first year",
              year: "2009",
              tag: "hardware",
              html: `<p>Jeff Dean gave a widely cited list in his LADIS 2009 talk. In a typical first year, a new cluster sees roughly 1,000 individual machine failures and thousands of hard-drive failures. It also sees about one power-distribution-unit failure, which makes 500–1,000 machines suddenly disappear, and about 20 rack failures. At that scale, hardware faults are routine.</p>`,
            },
            {
              org: "The 2012 leap second",
              title: "One kernel bug, every machine",
              year: "June 30, 2012",
              tag: "software",
              html: `<p>When the leap second was inserted, a Linux kernel bug struck many systems at the same moment. Java and MySQL processes were particularly affected, spinning at high CPU or hanging. Reddit and Mozilla were among those reporting problems. Restarting the application often didn't help, but rebooting or resetting the system clock did. This was a textbook correlated fault: every replica ran the same kernel.</p>`,
            },
            {
              org: "Amazon S3",
              title: "A mistyped playbook command",
              year: "Feb 28, 2017",
              tag: "human",
              html: `<p>While debugging, an authorized engineer ran a command from an established playbook with an incorrect input. It removed far more us-east-1 S3 servers than intended. These included servers for the index and placement subsystems, which then needed a full restart. The disruption lasted about four hours.</p>`,
            },
            {
              org: "CrowdStrike",
              title: "A content update pushed everywhere",
              year: "July 19, 2024",
              tag: "human / config",
              html: `<p>A faulty Falcon sensor update, Channel File 291, went to every online Windows host running a recent sensor version at once. Microsoft estimated that it crashed about 8.5 million Windows devices. The outage grounded flights and disrupted hospitals and banks. CrowdStrike then committed to rolling out these updates in stages.</p>`,
            },
          ],
        },
        {
          type: "callout",
          tone: "modern",
          html: `<p><strong>Hardware faults aren't always fail-stop.</strong> In 2021, Google and Meta reported CPUs that occasionally compute wrong results without crashing. Google's paper is "Cores that Don't Count"; Meta's is "Silent Data Corruptions at Scale". Redundancy can't catch a machine that confidently returns a wrong answer. End-to-end checksums and verification can.</p>
<p><strong>Config is code.</strong> On July 2, 2019, Cloudflare deployed a new WAF managed rule globally in one step. Its regular expression backtracked catastrophically and exhausted CPU on the machines serving HTTP and HTTPS traffic. This caused about 27 minutes of errors worldwide. Cloudflare then introduced staged rollouts for such rules. CrowdStrike's 2024 outage had the same shape at a much larger scale. A "content" change skipped the staging that code changes received.</p>`,
        },
        {
          type: "callout",
          tone: "interview",
          html: `<p>A common probe is "Your service runs on three replicas. Is it highly available?" Interviewers are testing whether you can separate fault classes. A good answer goes like this. Three replicas handle independent hardware faults, if the survivors have headroom. They do nothing against a bad deploy or a poison input that crashes every replica. Defend against those with canaries gated on error rates, automatic rollback and input validation. Use timeouts, backoff and circuit breakers against cascades. For a bonus point, add that disk failures are daily at 10,000 disks. Replacement must be automated.</p>`,
        },
        {
          type: "quiz",
          q: "You run every service on 3 replicas spread across separate racks and power feeds. Which event does this redundancy protect you against LEAST?",
          options: [
            "A disk dying on one replica",
            "A power supply failing in one rack",
            "A kernel bug triggered by a leap second on every machine",
            "Someone unplugging one server's network cable",
          ],
          answer: 2,
          explain: "Redundancy works when faults are independent: one disk, one rack or one cable. A bug in code that every replica runs is correlated. All three copies hit it at the same moment, as many Linux systems did on June 30, 2012. Option B is tempting because a power failure sounds big. But your replicas sit on separate racks and feeds, so it removes only one. Defend against correlated bugs with testing, isolation, restarts, staged rollouts and monitoring, not more identical copies.",
        },
      ],
    },
    // ------------------------------------------------------------------
    {
      id: "describing-load",
      title: "Scalability starts with the right load parameter",
      kicker: "Scalability",
      concepts: ["scalability", "load-parameters", "twitter-home-timeline", "fan-out"],
      blocks: [
        { type: "callout", tone: "insight", title: "In plain words", html: `<p>One post from a celebrity can take far more work to deliver than thousands of posts from people with few followers. To plan for growth, find what drives the work and look at how large it can get, not just the average.</p>` },
        {
          type: "problem",
          html: `<p>"Is your system scalable?" has no answer as asked. Scalable along which dimension, from what to what? Teams often optimize the obvious number: raw requests per second. Then the number that actually drives their costs catches them by surprise.</p>
<p>Twitter in 2012 is the classic case. It received only about 4.6k new tweets per second on average, an easy write rate. It still struggled: every tweet had to appear in every follower's home timeline, and timeline reads outnumbered tweets by roughly 65 to 1. Here, <em>fan-out</em> is the parameter that drives the work. Until you name it, you can't reason about growth at all.</p>`,
        },
        {
          type: "idea",
          html: `<p>Scalability means having a plan for growth along a <strong>named load parameter</strong>. Choose the parameter that dominates the work. For Twitter, that was the distribution of followers per user, which drives fan-out. It was not the tweet rate.</p>`,
        },
        {
          type: "text",
          html: `<p>A system that works today may not work next year, usually because of growth. Concurrent users might rise from 10,000 to 100,000, or from 1 million to 10 million. The system might also hold far more data. <strong>Scalability</strong> is a system's ability to cope with increased load. But it isn't a label. By themselves, "X is scalable" and "Y doesn't scale" mean nothing. Ask instead: <em>"if the system grows in this particular way, what are our options?"</em> And <em>"how can we add computing resources to handle the extra load?"</em></p>
<p>To ask these questions, first describe today's load with a few numbers. These are <strong>load parameters</strong>, and the right ones depend on the architecture. You might measure requests per second to a web server or a database's read/write ratio. A chat room might count simultaneously active users, while a cache uses its hit rate. Sometimes the average matters. Sometimes a few extreme cases dominate the bottleneck.</p>
<h3>Twitter's two operations (2012)</h3>
<p>The book's example uses figures from Raffi Krikorian's November 2012 talk "Timelines at Scale". They describe Twitter then, not now. Two operations dominated:</p>
<ul>
<li><strong>Post tweet:</strong> about 4.6k requests/s on average, over 12k/s at peak.</li>
<li><strong>Home timeline</strong> (view tweets from the people you follow): about 300k requests/s.</li>
</ul>
<p>Twelve thousand writes per second is not hard. The difficulty is <strong>fan-out</strong>. One tweet can create many more writes or lookups because each user follows many people and has many followers. There are two broad ways to get each tweet to the right readers.</p>
<p><strong>Approach 1, fan-out on read (pull).</strong> Posting inserts the tweet into a global collection. When someone opens a home timeline, the system looks up everyone they follow. It fetches those people's tweets and merges them by time. In a relational database, that is one query:</p>`,
        },
        {
          type: "code",
          lang: "sql",
          title: "Approach 1: the home timeline as a query",
          code: `SELECT tweets.*, users.*
  FROM tweets
  JOIN users   ON tweets.sender_id    = users.id
  JOIN follows ON follows.followee_id = users.id
 WHERE follows.follower_id = :current_user
 ORDER BY tweets.created_at DESC
 LIMIT 50;`,
          caption: "Cheap to write, expensive to read: every timeline view re-runs this join across everyone the reader follows.",
        },
        {
          type: "text",
          html: `<p><strong>Approach 2, fan-out on write (push).</strong> Keep a cache for each user's home timeline, like a mailbox of incoming tweets. When a user posts, look up all of their followers and insert the new tweet into each follower's timeline cache. Reading a home timeline is then cheap, because its result was computed ahead of time.</p>`,
        },
        {
          type: "diagram",
          title: "Fan-out on read versus fan-out on write",
          caption: "Pull does the work when someone reads: one lookup per followed account, then a merge. Push does it when someone writes: one insert per follower, so a read is a single lookup. Figures are Twitter's from November 2012.",
          svg: `<svg viewBox="0 0 400 358" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Fan-out on read merges tweets from followed accounts at read time; fan-out on write copies each tweet into every follower's timeline cache">
<defs>
<marker id="c1tw-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" style="fill: var(--viz-muted)"/></marker>
</defs>
<text x="16" y="20" font-size="13" font-weight="700">Approach 1 · fan-out on read (pull)</text>
<rect x="16" y="34" width="116" height="60" rx="8" style="fill: var(--viz-c3-soft); stroke: var(--viz-c3); stroke-width: 1.5"/>
<text x="74" y="58" text-anchor="middle" font-size="13" font-weight="700">tweets</text>
<text x="74" y="76" text-anchor="middle" font-size="12">one row per tweet</text>
<rect x="180" y="34" width="96" height="60" rx="8" style="fill: var(--viz-node); stroke: var(--viz-node-stroke); stroke-width: 1.5"/>
<text x="228" y="58" text-anchor="middle" font-size="13" font-weight="700">merge</text>
<text x="228" y="76" text-anchor="middle" font-size="12">by time</text>
<circle cx="350" cy="64" r="24" style="fill: var(--viz-c6-soft); stroke: var(--viz-c6); stroke-width: 1.5"/>
<text x="350" y="68" text-anchor="middle" font-size="12" font-weight="700">Bob</text>
<line x1="326" y1="64" x2="278" y2="64" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1tw-a)"/>
<line x1="180" y1="46" x2="134" y2="46" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1tw-a)"/>
<line x1="180" y1="64" x2="134" y2="64" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1tw-a)"/>
<line x1="180" y1="82" x2="134" y2="82" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1tw-a)"/>
<text x="200" y="114" text-anchor="middle" font-size="12">read: one lookup per followed account, then merge</text>
<text x="200" y="132" text-anchor="middle" font-size="12" font-weight="700" style="fill: var(--viz-c2)">300k timeline reads/s</text>
<line x1="16" y1="146" x2="384" y2="146" style="stroke: var(--viz-line); stroke-width: 1; fill: none"/>
<text x="16" y="170" font-size="13" font-weight="700">Approach 2 · fan-out on write (push)</text>
<circle cx="48" cy="240" r="24" style="fill: var(--viz-c6-soft); stroke: var(--viz-c6); stroke-width: 1.5"/>
<text x="48" y="244" text-anchor="middle" font-size="12" font-weight="700">Alice</text>
<text x="48" y="282" text-anchor="middle" font-size="12" font-weight="700" style="fill: var(--viz-c3)">4.6k tweets/s</text>
<text x="48" y="298" text-anchor="middle" font-size="12" style="fill: var(--viz-muted)">(12k peak)</text>
<line x1="72" y1="240" x2="94" y2="240" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1tw-a)"/>
<rect x="96" y="212" width="96" height="56" rx="8" style="fill: var(--viz-node); stroke: var(--viz-node-stroke); stroke-width: 1.5"/>
<text x="144" y="236" text-anchor="middle" font-size="13" font-weight="700">fan-out</text>
<text x="144" y="254" text-anchor="middle" font-size="12">workers</text>
<line x1="192" y1="234" x2="248" y2="203" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1tw-a)"/>
<line x1="192" y1="240" x2="248" y2="240" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1tw-a)"/>
<line x1="192" y1="246" x2="248" y2="277" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c1tw-a)"/>
<rect x="250" y="186" width="134" height="34" rx="8" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="317" y="207" text-anchor="middle" font-size="12">Bob's timeline</text>
<rect x="250" y="223" width="134" height="34" rx="8" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="317" y="244" text-anchor="middle" font-size="12">Cara's timeline</text>
<rect x="250" y="260" width="134" height="34" rx="8" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="317" y="281" text-anchor="middle" font-size="12">Dev's timeline</text>
<text x="200" y="324" text-anchor="middle" font-size="12">write: one insert per follower · read: one lookup</text>
<text x="200" y="346" text-anchor="middle" font-size="12" font-weight="700" style="fill: var(--viz-c3)">4.6k tweets/s × 75 followers ≈ 345k cache writes/s</text>
</svg>`,
        },
        {
          type: "text",
          html: `<h3>Why Twitter switched, and what it cost</h3>
<p>Twitter's first version used approach 1, but its systems struggled with home-timeline queries. So it switched to approach 2. The ratio explains why. Timeline reads (300k/s) outnumbered tweets (4.6k/s) by about 65 to 1. That is nearly two orders of magnitude. Doing the work once at write time beats repeating it at every read.</p>
<p>The bill arrives at write time. A tweet reaches about 75 followers on average. So 4.6k tweets/s become 4.6k × 75 ≈ <strong>345k writes/s</strong> into timeline caches. The average also hides huge variation. Some accounts had over 30 million followers. One of their tweets meant over 30 million writes, against a goal of delivering tweets within five seconds.</p>
<p>That fan-out runs <strong>asynchronously</strong>. The author's request returns once the tweet is stored, and background workers fill follower timelines. The five-second goal is a freshness target for that work, not the latency of posting. So a 30-million-follower tweet creates a backlog, not one slow request. That backlog delays everyone else's deliveries.</p>
<p>The visualization below plays both strategies plus the hybrid Twitter was moving to. A tiny animated network sits on top, with Twitter's 2012 numbers on a log scale below. The screen labels both assumptions: the fan-out capacity of 1M timeline writes/s and the accounts each reader follows.</p>`,
        },
        {
          type: "viz",
          id: "ch1/twitter-fanout",
          title: "Twitter timelines: fan-out on read vs write",
          caption: "Try Bob opens timeline under Pull. Then try Alice tweets and Celebrity tweets under Push, then the same buttons under Hybrid. Drag the sliders to change the load. Notice the celebrity's delivery bar blowing past the 5-second goal under Push. Hybrid turns that flood into one write plus a few lookups at read time.",
        },
        {
          type: "text",
          html: `<h3>The load parameter is the follower distribution</h3>
<p>The calculator makes the point. Fan-out on write costs depend on how many followers each tweet reaches, not on tweets per second. The key load parameter is the <strong>distribution of followers per user</strong>. Ideally, weight it by how often each user tweets. Your application will have a different key parameter, but the method transfers. Find the number that dominates the work and study its skew, not just its average.</p>
<p>That is where Twitter went next. In 2012 it was moving to a <strong>hybrid</strong>. Most users' tweets were still fanned out on write. But a small number of accounts with very large followings were exempt. Their tweets were fetched at read time and merged in, as in approach 1. Push for the many, pull for the few. Chapter 12 revisits the timeline as derived data, a kind of materialized view.</p>
<p>More generally, <strong>fan-out</strong> is the number of other calls or writes needed to serve one incoming request. A search query might go to 100 index shards. A page might call 30 microservices. The celebrity problem returns in Chapter 6 as hot keys in a partitioned database.</p>
<p>Some practical details go beyond the book. Timeline caches typically hold tweet IDs, and the tweets are fetched or "hydrated" at read time. Following someone means backfilling their recent tweets. Unfollows and deletions must propagate too. Timelines of users who haven't logged in for a while needn't be maintained at all. They can be rebuilt when the user returns.</p>`,
        },
        {
          type: "realworld",
          items: [
            {
              org: "Twitter",
              title: "The book's numbers",
              year: "Nov 2012",
              tag: "fan-out",
              html: `<p>Raffi Krikorian's QCon talk "Timelines at Scale", as cited in the book, gave these figures. Twitter saw 4.6k tweets/s on average, over 12k/s at peak, and 300k home-timeline reads/s. A tweet reached about 75 followers on average, which worked out to 345k timeline-cache writes/s. Some accounts had over 30M followers. The goal was delivering tweets within 5 seconds.</p>`,
            },
            {
              org: "Twitter",
              title: "What a timeline cache held",
              year: "2012",
              tag: "Redis",
              html: `<p>The same talk described home timelines kept in Redis clusters as lists of tweet IDs. Each list was reportedly capped at about 800 entries. Tweet bodies were hydrated from separate stores at read time. Each timeline was replicated on several Redis machines. This was a 2012 design, not a current figure.</p>`,
            },
            {
              org: "Mastodon",
              title: "Push, but not for everyone",
              tag: "open source",
              html: `<p>Mastodon fans posts out on write into per-user home feeds stored in Redis. Sidekiq background jobs do the work. Mastodon stops maintaining feeds for users who have been inactive for a while. Their feed is regenerated when they come back. Skipping inactive users is a load-parameter optimization.</p>`,
            },
            {
              org: "X (Twitter)",
              title: "Ranked feeds do read-time work",
              year: "2023",
              tag: "ranking",
              html: `<p>Twitter described its open-sourced recommendation algorithm in a March 2023 post. It said the "For You" pipeline runs about 5 billion times a day. Each request picks roughly 1,500 candidate tweets and ranks them. It finishes in under 1.5 seconds on average. That is heavy read-time work on top of precomputed data.</p>`,
            },
          ],
        },
        {
          type: "compare",
          title: "Where to put the work",
          items: [
            {
              title: "Fan-out on read (pull)",
              tone: "warn",
              html: `<p><strong>Write:</strong> one insert. <strong>Read:</strong> a lookup per followed account, plus a merge.</p><p>Good when reads are rare relative to writes, or for accounts with huge followings. Breaks when reads dominate, as Twitter's did.</p>`,
            },
            {
              title: "Fan-out on write (push)",
              tone: "info",
              html: `<p><strong>Write:</strong> one insert per follower, done asynchronously. <strong>Read:</strong> a single cache lookup.</p><p>Good when reads vastly outnumber writes. Breaks on skew: one celebrity post means millions of writes and a delivery backlog. Costs storage for every follower's copy.</p>`,
            },
            {
              title: "Hybrid",
              tone: "ok",
              html: `<p><strong>Push</strong> for ordinary accounts, <strong>pull</strong> for the few with huge followings, merged at read time.</p><p>Good when the follower distribution is heavily skewed, which it almost always is. Costs two code paths and a read-time merge.</p>`,
            },
          ],
        },
        {
          type: "callout",
          tone: "modern",
          html: `<p>Ranked feeds changed the picture again. The "For You" pipeline Twitter described in 2023 retrieves around 1,500 candidates per request. It ranks them with machine-learning models. Once more, a large share of the work happens at read time. Modern feeds are hybrid pipelines: precompute candidates where that's cheap, and rank at read time where it matters. The underlying question hasn't changed. Given your read/write ratio and your skew, where should the work go?</p>`,
        },
        {
          type: "callout",
          tone: "interview",
          html: `<p>"Design a news feed" is one of the most common system-design questions, and this section is its skeleton. Interviewers want you to <em>quantify</em> before choosing. A good answer starts with reads versus posts per second, average and maximum followers, and the freshness target. Pick push for ordinary accounts because reads dominate. Raise the celebrity problem unprompted, then propose the hybrid. Next, cover the practical details. Store IDs instead of full posts and cap timeline length. Skip inactive users and backfill on follow. Fan out asynchronously through a queue, so posting stays fast.</p>`,
        },
        {
          type: "quiz",
          q: "Twitter's tweet rate (about 4.6k/s) was low and easy to absorb. Why was it nonetheless the wrong number to plan around?",
          options: [
            "Tweets are tiny, so their volume doesn't matter",
            "Each tweet's cost depends on its author's follower count, so the skewed follower distribution, not the tweet rate, determines the fan-out work",
            "Writes are always cheaper than reads",
            "Timeline reads were cached, so only writes mattered",
          ],
          answer: 1,
          explain: "Under fan-out on write, one tweet costs one write per follower. That is about 75 on average, but over 30M for the biggest accounts. The distribution of followers per user, weighted by how often they tweet, sets the cost. Tweets per second hides that skew. Option D sounds plausible because timelines were indeed cached. But filling that cache is the fan-out work, which makes each write expensive.",
        },
      ],
    },
    // ------------------------------------------------------------------
    {
      id: "describing-performance",
      title: "Response time is a distribution, not a number",
      kicker: "Performance",
      concepts: ["response-time-vs-latency", "percentiles", "throughput", "slo-sla", "percentile-aggregation"],
      blocks: [
        { type: "callout", tone: "insight", title: "In plain words", html: `<p>An average can look fine even when a few people wait seconds for a page. Look at how long a typical request takes and how long the slow ones take, using the timings from all your servers.</p>` },
        {
          type: "problem",
          html: `<p>Once you can describe your load, you need to say how well you handle it. "Average response time: 120 ms" sounds precise but hides what users experience. The same request takes 40 ms one time and 2 seconds the next. Garbage-collection pauses, retransmitted packets and queueing cause that variation.</p>
<p>An average blends a few disastrous requests with many fast ones. It jumps when one request times out. It can also stay flat while 1% of users time out. You need a description of the whole distribution. You also need a way to combine it across servers and time windows without lying.</p>`,
        },
        {
          type: "idea",
          html: `<p>Treat response time as a <strong>distribution</strong>. Use the median for the typical experience and high percentiles for the tail. To aggregate, merge histograms; never average percentiles.</p>`,
        },
        {
          type: "text",
          html: `<p>Once you've described the load, ask what happens if it grows. <em>With the same CPU, memory and network bandwidth, how does performance change as a load parameter grows?</em> Or flip the question: <em>how much more capacity would you need to keep performance the same?</em> Either way, you need a way to measure performance.</p>
<p>For a batch system such as Hadoop, you usually care about <strong>throughput</strong>, or how many records it processes per second. You can also measure how long a job takes on a dataset of a given size. Ideally, job time = dataset size / throughput. In practice it takes longer because of skew and waiting for the slowest task, as Chapter 10 shows. An online system cares more about <strong>response time</strong>: the time between a client sending a request and receiving the response. That time has several parts:</p>`,
        },
        {
          type: "diagram",
          title: "What \"response time\" includes",
          caption: "The client's stopwatch covers everything. A timer inside the request handler sees only the service time, which is how server-side metrics can look healthy while users wait in queues.",
          svg: `<svg viewBox="0 28 400 188" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Response time is network delay plus queueing plus service time plus network delay back; latency in the book's sense is the waiting part">
<path d="M20 66 V58 H200 V66" style="fill: none; stroke: var(--viz-warn); stroke-width: 1.5"/>
<text x="20" y="46" font-size="12" font-weight="600">latency (book's sense): waiting to be handled</text>
<rect x="20" y="78" width="70" height="30" style="fill: var(--viz-grid); stroke: var(--viz-line); stroke-width: 1"/>
<rect x="90" y="78" width="110" height="30" style="fill: var(--viz-warn-soft); stroke: var(--viz-warn); stroke-width: 1"/>
<rect x="200" y="78" width="120" height="30" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1"/>
<rect x="320" y="78" width="60" height="30" style="fill: var(--viz-grid); stroke: var(--viz-line); stroke-width: 1"/>
<text x="55" y="98" text-anchor="middle" font-size="12" style="fill: var(--viz-muted)">network</text>
<text x="145" y="98" text-anchor="middle" font-size="12">queue</text>
<text x="260" y="98" text-anchor="middle" font-size="12" font-weight="700">service time</text>
<text x="350" y="98" text-anchor="middle" font-size="12" style="fill: var(--viz-muted)">network</text>
<path d="M200 116 V124 H320 V116" style="fill: none; stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="260" y="140" text-anchor="middle" font-size="12">timer inside the handler</text>
<path d="M20 152 V160 H380 V152" style="fill: none; stroke: var(--viz-c6); stroke-width: 1.5"/>
<text x="200" y="178" text-anchor="middle" font-size="12" font-weight="700">response time = what the client measures</text>
<text x="200" y="206" text-anchor="middle" font-size="12" style="fill: var(--viz-muted)">Everyday use of "latency" is looser: say which you mean.</text>
</svg>`,
        },
        {
          type: "text",
          html: `<h3>Latency is not response time</h3>
<p>People often use these words as synonyms, but the book separates them. <strong>Response time</strong> is what the client sees. It includes the actual work of processing the request, called the <em>service time</em>, plus network and queueing delays. <strong>Latency</strong> is the time a request spends waiting to be handled. While <em>latent</em>, it is awaiting service. Not everyone follows this distinction, so say which you mean.</p>
<h3>One request, many answers</h3>
<p>Send the same request repeatedly and the response time differs each time. Across many requests, response time forms a <strong>distribution</strong>. Most requests are reasonably fast, but occasional outliers take much longer. Some outliers are genuinely expensive requests. Identical requests can get unlucky too. A context switch might hand the CPU to a background process. A lost packet needs a TCP retransmission. Garbage collection can pause the process, or a page fault can force a disk read. Even mechanical vibration in the server rack can add delay.</p>
<h3>Why the mean misleads</h3>
<p>Dashboards love the <strong>mean</strong>, but it doesn't tell you how many users actually experienced that delay. <strong>Percentiles</strong> work better. Sort the response times from fastest to slowest. The <strong>median</strong> (p50) is the halfway point: half of requests are faster and half slower. But the median describes one request. Suppose a page loads five resources. The user's chance of at least one being slower than the median is far above 50%. With five independent requests, it is 1 − 0.5<sup>5</sup> ≈ 97%.</p>
<p>To see how bad the outliers are, look higher. <strong>p95, p99 and p999</strong> (99.9th) are the thresholds that 95%, 99% and 99.9% of requests are faster than. These <strong>tail latencies</strong> directly shape users' experience.</p>
<p>The sandbox below holds 2,000 synthetic response times. They are illustrative, not measured. Live markers show the mean and four percentiles. Switch on real sources of slowness, append 30-second timeouts, or split traffic across two servers.</p>`,
        },
        {
          type: "viz",
          id: "ch1/percentiles",
          title: "Mean vs percentiles",
          caption: "Try adding a 30 s timeout or two. Then toggle TCP retransmits and cache misses, and switch to Two servers. Notice that one timeout shifts the mean while the median barely moves. Each source of slowness moves a different percentile. Also, the average of the two servers' p99s lands well below the true p99.",
        },
        {
          type: "text",
          html: `<p>Each source of slowness lived in a different part of the distribution. Cache misses (5% of requests) moved p95 and p99 but barely moved the median. Retransmits (0.5%) barely touched p95 yet roughly doubled p99.9. One timeout moved the mean by about 15 ms without changing the typical request. No single number captures that. A handful of percentiles does.</p>
<h3>Which percentile should you care about?</h3>
<p>Amazon writes the response-time targets of its internal services at p99.9. Only 1 request in 1,000 exceeds that threshold. Why care about so few? Those slow requests are not random. They tend to come from customers with long purchase histories, whose accounts carry the most data. Those are the customers Amazon least wants to lose. The book also cites Amazon's finding that 100 ms of added response time cost about 1% of sales. A separate report tied a one-second delay to a 16% drop in a customer-satisfaction score.</p>
<p>There is a limit. Amazon judged optimizing p99.99 (1 in 10,000) too expensive. Random events outside your control dominate the extreme tail. Each extra nine costs more for less benefit.</p>
<h3>SLOs and SLAs</h3>
<p>Percentiles go into targets and contracts. A <strong>service level objective (SLO)</strong> or <strong>service level agreement (SLA)</strong> defines expected performance and availability. For example, a service might count as up when its median response time is under 200 ms and its p99 is under 1 s. Slower than that, and it might as well be down. The service must then be up at least 99.9% of the time. Miss an SLA and clients may be owed a refund.</p>
<p>Google's SRE vocabulary, which goes beyond the book, splits this three ways. A <strong>service level indicator (SLI)</strong> is a measurement, such as the fraction of requests that finish within 300 ms at the load balancer. The <strong>SLO</strong> is your internal target for that indicator over a window. The <strong>SLA</strong> is the external contract with consequences. Latency SLIs should use percentiles or "fraction under a threshold", never a mean.</p>
<h3>Computing percentiles in production</h3>
<p>Dashboards typically keep a rolling window, such as the last 10 minutes of requests. They recompute percentiles every minute. Keeping and sorting every value is expensive. Real systems use cheap approximations such as forward decay, t-digest and HdrHistogram.</p>
<p>Aggregation is where teams go wrong. Teams might average percentiles to lower time resolution or combine machines. That is mathematically meaningless. Instead, <strong>add the histograms</strong> or merge the sketches. Then compute the percentile from the combined data. The sandbox's Two servers mode does this for its "true p99".</p>`,
        },
        {
          type: "callout",
          tone: "mistake",
          title: "Three latency myths",
          html: `<ul>
<li><strong>"Average the per-server p99s to get the fleet's p99."</strong> Percentiles don't average. In the sandbox, the average comes out far too low. With other data, it can be too high. Merge the histograms instead.</li>
<li><strong>"A p99 of 200 ms means 99% of users are fine."</strong> Percentiles count requests, not users. Heavy users send many requests and hit the tail far more often than 1% of the time.</li>
<li><strong>"Mean ± standard deviation summarizes latency."</strong> Those suit symmetric, bell-shaped data. Response times are skewed and often have several humps, such as cache hit versus miss. A standard deviation describes no real request.</li>
</ul>`,
        },
        {
          type: "realworld",
          items: [
            {
              org: "Amazon",
              title: "Dynamo's SLA at the 99.9th percentile",
              year: "2007",
              tag: "paper",
              html: `<p>The Dynamo paper gives a typical internal SLA. Respond within 300 ms for 99.9% of requests at a peak load of 500 requests per second. Amazon targets the 99.9th percentile rather than the mean or median. The goal is a good experience for all customers, including the ones whose requests are slowest. One page can call over 150 services, each bound by such a contract.</p>`,
            },
            {
              org: "Amazon",
              title: "Latency and sales",
              tag: "as reported",
              html: `<p>The book cites Amazon's observation that a 100 ms increase in response time reduced sales by about 1%. This is an often-repeated internal finding, not a published study. Treat the exact figure as reported, not as something you measured.</p>`,
            },
            {
              org: "Google SRE",
              title: "SLIs, SLOs and error budgets",
              year: "2016",
              tag: "book",
              html: `<p>Google's <em>Site Reliability Engineering</em> book frames service health as SLIs and SLOs. It recommends percentiles rather than averages for latency. Error budgets, meaning 100% minus the SLO, help teams decide when to ship and when to slow down.</p>`,
            },
            {
              org: "Prometheus / DDSketch",
              title: "Aggregating correctly",
              tag: "monitoring",
              html: `<p>Prometheus' documentation warns that quantiles from summaries can't be aggregated across instances and recommends histograms with <code>histogram_quantile</code> instead. DDSketch (VLDB 2019) is a mergeable quantile sketch with relative-error guarantees, built for exactly this kind of aggregation.</p>`,
            },
          ],
        },
        {
          type: "callout",
          tone: "modern",
          html: `<p>Monitoring tools have absorbed the "merge histograms, never average percentiles" lesson. You can sum Prometheus histogram buckets from many instances. Then turn them into a percentile with <code>histogram_quantile</code>. Precomputed summary quantiles can't be combined. Prometheus and OpenTelemetry have exponential (native) histograms. Mergeable sketches such as Datadog's DDSketch are another option. Both make correct aggregation cheap across thousands of hosts.</p>`,
        },
        {
          type: "callout",
          tone: "interview",
          html: `<p>When asked to set a performance target, interviewers want a precise measure and an awareness of the traps. Avoid "average latency under 100 ms". Say something like "p50 under 100 ms and p99 under 500 ms, measured at the load balancer over 28 days, at an expected peak of 2k requests/s". Server-side timers miss queueing, so measure close to the client. See "Why the queue, not the work, makes requests slow". Aggregate by merging histograms. Finally, a page that fans out to many backends turns their tail into the common case. See "Why the slowest call wins".</p>`,
        },
        {
          type: "quiz",
          q: "A service reports a mean response time of 120 ms and a median of 40 ms. What does this most likely tell you?",
          options: [
            "Most requests take around 120 ms",
            "The distribution is skewed: a minority of very slow requests pulls the mean far above the typical request",
            "The measurement is broken, because the mean can't exceed the median",
            "The p99 must be about 240 ms",
          ],
          answer: 1,
          explain: "Response times are right-skewed. Most are fast, but a few very slow requests pull the mean up until it describes almost no actual request. The median says half of requests finish within 40 ms. Option C is wrong because nothing forces the mean and median to match. They coincide only for symmetric distributions. A mean above the median is the normal sign of a long tail. Option D is also wrong: you can't derive p99 from these two numbers. You have to measure the tail.",
        },
      ],
    },
  ],
});
