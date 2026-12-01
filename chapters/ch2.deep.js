// Chapter 2 deep dive, part 1 (hook + first half of the sections). Authoring guide: docs/AUTHORING.md
DDIA.registerDeepDive("ch2", {
  hook: `
<p>Try a thought experiment. The company is hypothetical. It's 2010, and a startup is building a professional network. Every profile is a JSON document: a name, a summary, an array of jobs and an array of schools. The profile page loads with one read. The objects in the code look exactly like the stored data, and nobody has ever written a migration. Life is good.</p>
<p>Then the product grows. Employers become company pages with logos and news feeds. Users start recommending each other, and every recommendation must show the recommender's current name and photo. A product manager asks, "who else worked at this company?" The profiles are trees, each rooted at a user. The only ways to answer are scanning all of them or maintaining an extra index on the embedded field.</p>
<p>Then a real event. On October 28, 2021, Facebook, Inc. renamed itself Meta Platforms. Our startup must find every profile that copied the string "Facebook" into a job entry, then update it. If that job dies halfway through, some profiles say one thing and the rest say another. A competitor that stored an employer ID instead changed one row.</p>
<p>Nothing about the startup's data was wrong in 2010. It started as a tree and quietly became a graph. The data model decided which questions were cheap and which became a project. This chapter is about making that decision on purpose. It compares the <strong>relational</strong>, <strong>document</strong> and <strong>graph</strong> models, along with the query languages built for each: declarative SQL, MapReduce, Cypher, SPARQL and Datalog.</p>`,
  sections: [
    // ------------------------------------------------------------------
    {
      id: "why-data-models",
      title: "Every data model is a bet on which questions will be cheap",
      kicker: "Motivation",
      concepts: ["relational-model", "nosql", "polyglot-persistence"],
      blocks: [
        { type: "callout", tone: "insight", title: "In plain words", html: `<p>Choosing a database decides which questions are easy and which become projects. Match the way you store data to the way you use it, and expect one app to need more than one approach.</p>` },
        {
          type: "problem",
          html: `<p>Three engineers are choosing a database for a new professional-network product. The first knows PostgreSQL and wants to use it. The second notes that profiles are JSON, so MongoDB would ship faster. The third sees a social network and says a graph database is obvious. Each is right about one slice of the data. That's why the argument never ends.</p>
<p>A wrong choice doesn't hurt on day one. It hurts in year two. A question that should take one line of query becomes a hand-written batch job. Renaming a company means rewriting millions of records. Adding a field needs a maintenance window.</p>
<p>Both naive strategies fail. "Pick whatever is fashionable, or whatever folklore says scales" ignores the shape of the data. "Find the one right database" misses something too. One application holds several shapes: résumés are trees, employers are shared entities, and connections between people form a graph.</p>`,
        },
        {
          type: "idea",
          html: `<p>A data model is a bet on which questions will be cheap to ask. No single bet wins for every access pattern. Match the model to the <strong>shape of your relationships</strong>, and accept that one application may need more than one model.</p>`,
        },
        {
          type: "text",
          html: `<h3>Models all the way down</h3>
<p>Most software is a stack of models. Each layer describes its data using the layer underneath. Application developers start with the real world: people, companies, job changes and payments. They capture it in objects, data structures and the APIs that operate on them. To store those structures, they translate them into a <strong>general-purpose data model</strong>. That could mean rows in tables, JSON documents, or vertices and edges in a graph.</p>
<p>Inside the database, engineers choose a byte layout for those tables, documents or graphs. The layout works in memory, on disk and over the network, and makes the data fast to query and search. Chapter 3 opens that box. Further down, hardware turns bytes into voltages, magnetism and light. Every layer hides the mess beneath it behind a clean interface. You can work on one layer without understanding all the others.</p>`,
        },
        {
          type: "diagram",
          title: "Layers of data models",
          caption: "Each layer is expressed in terms of the one below and hides it. This chapter is about the violet layer: the general-purpose model your application's data is translated into. That model decides which questions are easy to ask.",
          svg: `<svg viewBox="0 0 640 264" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Four stacked layers: application objects, data model, storage engine, hardware; each represented in terms of the one below">
<defs>
<marker id="c2ly-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" style="fill: var(--viz-muted)"/></marker>
</defs>
<rect x="16" y="8" width="544" height="46" rx="10" style="fill: var(--viz-c6-soft); stroke: var(--viz-c6); stroke-width: 1.5"/>
<text x="32" y="36" font-size="13"><tspan font-weight="700">Application:</tspan> objects and data structures</text>
<text x="544" y="36" text-anchor="end" font-size="12" font-family="ui-monospace, Menlo, monospace" style="fill: var(--viz-c6)">user.positions[ ]</text>
<line x1="96" y1="56" x2="96" y2="74" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c2ly-a)"/>
<text x="108" y="70" font-size="12" style="fill: var(--viz-muted)">represented as</text>
<rect x="16" y="76" width="544" height="46" rx="10" style="fill: var(--viz-c1-soft); stroke: var(--viz-c1); stroke-width: 1.5"/>
<text x="32" y="104" font-size="13"><tspan font-weight="700">Data model:</tspan> tables, JSON documents, graphs</text>
<rect x="430" y="88" width="30" height="22" rx="2" style="fill: none; stroke: var(--viz-c1); stroke-width: 1.3"/>
<path d="M440 88 V110 M450 88 V110 M430 95.3 H460 M430 102.7 H460" style="fill: none; stroke: var(--viz-c1); stroke-width: 1"/>
<text x="488" y="105" text-anchor="middle" font-size="14" font-weight="700" font-family="ui-monospace, Menlo, monospace" style="fill: var(--viz-c1)">{ }</text>
<path d="M520 92 L546 92 L533 108 Z" style="fill: none; stroke: var(--viz-c1); stroke-width: 1.3"/>
<circle cx="520" cy="92" r="4" style="fill: var(--viz-c1)"/>
<circle cx="546" cy="92" r="4" style="fill: var(--viz-c1)"/>
<circle cx="533" cy="108" r="4" style="fill: var(--viz-c1)"/>
<line x1="96" y1="124" x2="96" y2="142" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c2ly-a)"/>
<text x="108" y="138" font-size="12" style="fill: var(--viz-muted)">represented as</text>
<rect x="16" y="144" width="544" height="46" rx="10" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="32" y="172" font-size="13"><tspan font-weight="700">Storage engine:</tspan> bytes in memory, on disk, on the network</text>
<text x="544" y="172" text-anchor="end" font-size="12" style="fill: var(--viz-muted)">Chapter 3</text>
<line x1="96" y1="192" x2="96" y2="210" style="stroke: var(--viz-muted); stroke-width: 1.5; fill: none" marker-end="url(#c2ly-a)"/>
<text x="108" y="206" font-size="12" style="fill: var(--viz-muted)">represented as</text>
<rect x="16" y="212" width="544" height="46" rx="10" style="fill: var(--viz-node); stroke: var(--viz-node-stroke); stroke-width: 1.5"/>
<text x="32" y="240" font-size="13"><tspan font-weight="700">Hardware:</tspan> electrical currents, magnetic fields, pulses of light</text>
<path d="M572 10 H586 V256 H572" style="fill: none; stroke: var(--viz-muted); stroke-width: 1.5"/>
<text x="604" y="133" text-anchor="middle" font-size="12" transform="rotate(90 604 133)" style="fill: var(--viz-muted)">each layer hides the one below</text>
</svg>`,
        },
        {
          type: "text",
          html: `<p>The middle layer matters more than it looks. It shapes how you reason about the problem, not just how the code looks. Some questions are natural and fast in a given model. Others are clumsy or slow. Some hurt enough that teams quietly stop asking them. Choosing a model sorts your future questions into those groups.</p>
<p>This chapter compares three general-purpose models: <strong>relational</strong>, <strong>document</strong> and <strong>graph</strong>. It also covers their query languages: SQL, MongoDB's query and aggregation APIs and MapReduce, Cypher, SPARQL and Datalog. Chapter 3 covers how each model is laid out on disk. Chapter 4 covers how data is encoded when it travels between processes.</p>`,
        },
        {
          type: "timeline",
          title: "Fifty years of data-model fashions",
          items: [
            { year: "1968", html: `IBM ships <strong>IMS</strong>, a hierarchical database originally built for stock-keeping in the Apollo space program.` },
            { year: "1970", html: `Edgar Codd publishes the <strong>relational model</strong> in Communications of the ACM. Many doubt it can be implemented efficiently.` },
            { year: "1970s", html: `The <strong>network model</strong> (standardized by the CODASYL committee) and the hierarchical model are the main alternatives to relational.` },
            { year: "1979", html: `Oracle V2 ships; it is generally cited as the first commercially available SQL relational database.` },
            { year: "Mid-1980s", html: `Relational databases with SQL become the standard tool for business data processing.` },
            { year: "Late 1980s", html: `<strong>Object databases</strong> promise to remove the gap between objects and tables. They stay niche.` },
            { year: "Early 2000s", html: `<strong>XML databases</strong> have their turn. They stay niche too.` },
            { year: "2006–07", html: `Google's Bigtable and Amazon's Dynamo papers inspire HBase, Cassandra, Riak and Voldemort.` },
            { year: "2009", html: `"<strong>NoSQL</strong>" appears as a hashtag for a meetup, and becomes the name of a movement.` },
            { year: "2012", html: `Google's <strong>Spanner</strong> paper shows a globally distributed database with transactions; a full SQL engine follows (SIGMOD 2017).` },
          ],
        },
        {
          type: "text",
          html: `<h3>Why relational won, and kept winning</h3>
<p>Codd's 1970 proposal was radically simple. All data lives in <strong>relations</strong>, which SQL calls tables. A relation is just an unordered set of <strong>tuples</strong>, or rows. By the mid-1980s, relational databases with SQL were the default for data with some regular structure. They have stayed dominant ever since.</p>
<p>The relational model grew up on business mainframes. It ran <em>transaction processing</em>, such as sales, bank transfers and airline bookings. It also ran <em>batch processing</em>, such as invoices, payroll and reports. Codd wanted a simpler interface that hid how data was physically stored. That interface stretched far beyond its origins. The same model now runs publishing, social networks, e-commerce, games and SaaS products, most of which look nothing like payroll. Each challenger in the timeline above generated hype and found niches, then faded without displacing it.</p>
<h3>NoSQL: a hashtag, not a technology</h3>
<p>The latest wave got its name almost by accident. "NoSQL" was a catchy Twitter hashtag for a 2009 meetup about open-source, distributed, non-relational databases. People later reinterpreted it as "Not Only SQL". It names a movement, not a technology. Key-value stores, wide-column stores, document databases and graph databases have little in common beyond what they are not. Four forces drove adoption:</p>
<ol>
<li><strong>Scale:</strong> datasets or write throughput bigger than the relational products of the time could easily handle.</li>
<li><strong>Open source:</strong> a widespread preference for free software over expensive commercial databases.</li>
<li><strong>Specialized queries:</strong> operations the relational model supports poorly, such as following deep chains of relationships.</li>
<li><strong>Schema frustration:</strong> a wish for a more dynamic, expressive data model than rigid relational schemas allowed.</li>
</ol>
<h3>Two myths to retire</h3>
<p>"Relational can't scale" confuses a model with particular implementations in a particular era. Tables, rows and joins don't forbid partitioning data across machines. Distributed SQL databases now do exactly that. "NoSQL means no schema" is the other myth. The data still has a structure that every reader depends on. It just isn't declared in one place. See <a href="#/ch2/learn/schema-flexibility">Schemaless isn't schema-free</a>.</p>`,
        },
        {
          type: "realworld",
          items: [
            {
              org: "IBM IMS",
              title: "The original document-shaped database",
              year: "1968",
              tag: "hierarchical",
              html: `<p>IBM's Information Management System was developed for stock-keeping in the Apollo space program. It was first released commercially in 1968. It stored records as nested trees, the design that document databases echo today. See <a href="#/ch2/learn/repeating-history">Document databases are repeating history</a>.</p>`,
            },
            {
              org: "Edgar F. Codd / IBM Research",
              title: "The relational model",
              year: "1970",
              tag: "paper",
              html: `<p>Codd's "A Relational Model of Data for Large Shared Data Banks" appeared in Communications of the ACM in 1970. He received the Turing Award in 1981. Oracle V2 (1979) is generally cited as the first commercially available SQL relational database.</p>`,
            },
            {
              org: "The NoSQL meetup",
              title: "A name that outgrew its event",
              year: "2009",
              tag: "origin",
              html: `<p>The hashtag was coined for a meetup on open-source, distributed, non-relational databases. The event was widely reported as held in San Francisco in June 2009 and organized by Johan Oskarsson. Soon the label stood for the whole wave of non-relational systems.</p>`,
            },
            {
              org: "Google Spanner and distributed SQL",
              title: "Scale without giving up SQL",
              year: "2012",
              tag: "distributed SQL",
              html: `<p>Spanner (OSDI 2012) showed a globally distributed database with transactions. The SIGMOD 2017 paper "Spanner: Becoming a SQL System" describes its full SQL engine. CockroachDB (1.0 in 2017), YugabyteDB and TiDB followed. Together they undercut the idea that scale requires giving up the relational model.</p>`,
            },
          ],
        },
        {
          type: "callout",
          tone: "modern",
          html: `<p>Since the book, the camps have kept converging. Distributed SQL databases such as Spanner, CockroachDB, YugabyteDB and TiDB partition relational tables across many machines with transactions. That removes the main reason scale once pointed people to NoSQL. PostgreSQL and MySQL store and index JSON. MongoDB gained joins through <code>$lookup</code>, plus multi-document transactions.</p>
<p>Vector similarity search followed the same arc. It arrived in specialized vector databases. General-purpose databases soon added vector indexes, such as the pgvector extension for PostgreSQL. Many products are now multi-model. The useful question is no longer "SQL or NoSQL?" It's "which model fits this access pattern?"</p>`,
        },
        {
          type: "text",
          html: `<h3>Polyglot persistence</h3>
<p>Different applications have different needs, and so do different parts of one application. The realistic future is not one winner. It's <strong>polyglot persistence</strong>: relational databases used alongside non-relational stores, each chosen for the access pattern it serves. You pay in operations: more systems to run and upgrade, and more copies of data to keep consistent. Chapter 11's change data capture and Chapter 12's derived data cover doing that safely.</p>
<p>Back to the three engineers: each wins a slice. The profile's summary, positions and schools form a self-contained tree loaded as a unit. It fits a document or a JSON column in PostgreSQL. Employers, schools and regions are shared entities that many profiles point to. Store each in one place behind an ID, which means joins. "People you may know" walks connections of unknown depth. That suits a graph database or a precomputed index. That's the chapter's thesis; the following sections justify each part.</p>
<p>Some data fits none of the three. Examples include similarity search over genome databases such as GenBank and petabyte-scale particle-physics analysis at the Large Hadron Collider. Full-text search over inverted indexes is another, covered in Chapter 3. When a domain's questions are different enough, it grows a specialized model of its own.</p>`,
        },
        {
          type: "keypoints",
          title: "The three models in this chapter",
          items: [
            `<strong>Relational:</strong> flat tables use IDs for relationships, then joins to resolve them. Best when many-to-one and many-to-many relationships dominate and you need ad-hoc queries.`,
            `<strong>Document:</strong> self-contained JSON trees. Best for one-to-many data loaded and saved together, with few references between documents.`,
            `<strong>Graph:</strong> anything may relate to anything. Best when the relationships are the point and queries follow connections of unknown depth.`,
            `<strong>Query languages:</strong> SQL, Cypher, SPARQL and Datalog are declarative, so the database decides how to find the data. MapReduce sits halfway between declarative and imperative.`,
          ],
        },
        {
          type: "callout",
          tone: "interview",
          html: `<p>"Which database would you use?" rarely tests brand knowledge. Interviewers want you to start with the shape of the data and the access patterns. A good answer goes like this. Profiles are tree-shaped and read whole, so use a document or a JSON column. Companies are shared and get renamed, so reference them by ID.</p>
<p>Connection queries are multi-hop, so use a graph store or a precomputed index, kept in sync by change data capture. Then name the cost. Every extra store is another system to operate and another copy to keep consistent. The classic weak answer is "MongoDB because it scales" or "SQL because it's ACID", with no reference to the queries.</p>`,
        },
        {
          type: "quiz",
          q: "A teammate says: \"We need NoSQL because relational databases can't scale.\" What's the best response, based on this chapter?",
          options: [
            "Agree: the relational model forbids partitioning a table across machines.",
            "Scale was one historical driver, but it described particular products, not the model. Distributed SQL databases partition relational data today. Choose the model by the shape of your data and queries.",
            "Disagree: NoSQL databases never scale better than relational ones.",
            "Agree, because NoSQL databases have no schema, which makes them faster.",
          ],
          answer: 1,
          explain: "NoSQL rose for four reasons: scale, open source, specialized queries and schema flexibility. The scale complaint concerned relational products of the late 2000s. Spanner, CockroachDB and others partition relational data today. Option C overcorrects. Some non-relational stores really were easier to scale out for particular workloads. Option D repeats two myths. 'Schemaless' data still has an implicit schema, and a missing schema doesn't make anything faster by itself.",
        },
      ],
    },
    // ------------------------------------------------------------------
    {
      id: "impedance-mismatch",
      title: "One résumé, four tables: the object-relational mismatch",
      kicker: "Relational vs document",
      concepts: ["object-relational-impedance-mismatch", "document-model", "relational-model"],
      blocks: [
        { type: "callout", tone: "insight", title: "In plain words", html: `<p>Your code holds a profile as one object, but a database with tables splits it across several. Storing it as one document makes loading it a single read, but only while every piece belongs to that profile alone.</p>` },
        {
          type: "problem",
          html: `<p>Picture a professional-network profile. It has a user's name and summary, past jobs, schools and a few contact links. In application code, that's one object holding a few collections. A normalized relational schema shreds it into four tables: <code>users</code>, <code>positions</code>, <code>education</code> and <code>contact_info</code>. Each child table is keyed by <code>user_id</code>. Loading one profile takes a multi-way join or a burst of queries. Saving it touches four tables.</p>
<p>An ORM such as Hibernate or Active Record writes that translation for you, but the abstraction leaks. With lazy loading, one page view quietly triggers several queries: one for the user, one for positions, then one per position to fetch its company. The naive escape is serializing the whole object into one text column. That gets you one read, but the database can no longer see inside the profile to query or index it.</p>`,
        },
        {
          type: "idea",
          html: `<p>Sometimes data is a self-contained tree of one-to-many relationships, loaded and saved as a unit. Store it as one <strong>document</strong> and the translation layer disappears. You also get <strong>locality</strong>: one read fetches the whole tree.</p>`,
        },
        {
          type: "text",
          html: `<h3>A profile has one-to-many parts</h3>
<p>Take one profile, user 251. Some fields occur exactly once per user: <code>first_name</code>, <code>last_name</code> and <code>summary</code>. They map cleanly onto columns in a <code>users</code> table. But most people have held more than one job and attended more than one school. They also list more than one way to reach them. Each collection has a <strong>one-to-many</strong> relationship with the user. A single row has no natural slot for a collection. Relational designers have three options:</p>
<ol>
<li><strong>Normalize into separate tables.</strong> Positions, education and contact info each get a table with a foreign key back to <code>users</code>. This traditional design is on the left of the diagram below.</li>
<li><strong>Use structured types or a queryable document column.</strong> SQL:1999 added structured types and arrays. Oracle, IBM DB2, SQL Server and PostgreSQL support XML and/or JSON columns that the database can query and index inside. Several items live in one row and stay visible to queries.</li>
<li><strong>Store an opaque blob.</strong> Encode jobs, schools and contacts as JSON or XML text in a plain text column. Let the application parse it. That's simple, but the database can't look inside. You can't query or index by school or job title.</li>
</ol>
<p>A document database takes a fourth view: the profile <em>is</em> the record. Positions and education become arrays inside it. Contact info becomes a nested object. The one-to-many relationships form an explicit <strong>tree</strong>.</p>`,
        },
        {
          type: "diagram",
          title: "The same profile as tables and as a tree",
          caption: "Left: the normalized profile spreads over four tables linked by foreign keys. Reading it means joining them back together. Right: the one-to-many parts nest under the user in a document. The whole tree is one record.",
          svg: `<svg viewBox="0 0 640 304" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Left: a users table with three child tables positions, education and contact_info pointing back to it. Right: a tree rooted at user 251 with branches positions, education and contact_info">
<defs>
<marker id="c2im-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" style="fill: var(--viz-c2)"/></marker>
</defs>
<rect x="84" y="8" width="156" height="24" rx="4" style="fill: var(--viz-c1-soft); stroke: var(--viz-c1); stroke-width: 1.5"/>
<text x="162" y="25" text-anchor="middle" font-size="13" font-weight="700">users</text>
<rect x="84" y="32" width="156" height="78" style="fill: var(--viz-node); stroke: var(--viz-c1); stroke-width: 1.5"/>
<text x="94" y="50" font-size="12" font-family="ui-monospace, Menlo, monospace">user_id PK</text>
<text x="94" y="68" font-size="12" font-family="ui-monospace, Menlo, monospace">first_name</text>
<text x="94" y="86" font-size="12" font-family="ui-monospace, Menlo, monospace">last_name</text>
<text x="94" y="104" font-size="12" font-family="ui-monospace, Menlo, monospace">summary</text>
<rect x="8" y="150" width="98" height="24" rx="4" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="57" y="167" text-anchor="middle" font-size="12" font-weight="700">positions</text>
<rect x="8" y="174" width="98" height="78" style="fill: var(--viz-node); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="16" y="192" font-size="12" font-family="ui-monospace, Menlo, monospace">id</text>
<text x="16" y="210" font-size="12" font-family="ui-monospace, Menlo, monospace" style="fill: var(--viz-c2)">user_id FK</text>
<text x="16" y="228" font-size="12" font-family="ui-monospace, Menlo, monospace">job_title</text>
<text x="16" y="246" font-size="12" font-family="ui-monospace, Menlo, monospace">org</text>
<rect x="112" y="150" width="98" height="24" rx="4" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="161" y="167" text-anchor="middle" font-size="12" font-weight="700">education</text>
<rect x="112" y="174" width="98" height="78" style="fill: var(--viz-node); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="120" y="192" font-size="12" font-family="ui-monospace, Menlo, monospace">id</text>
<text x="120" y="210" font-size="12" font-family="ui-monospace, Menlo, monospace" style="fill: var(--viz-c2)">user_id FK</text>
<text x="120" y="228" font-size="12" font-family="ui-monospace, Menlo, monospace">school</text>
<text x="120" y="246" font-size="12" font-family="ui-monospace, Menlo, monospace">start, end</text>
<rect x="216" y="150" width="104" height="24" rx="4" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="268" y="167" text-anchor="middle" font-size="12" font-weight="700">contact_info</text>
<rect x="216" y="174" width="104" height="78" style="fill: var(--viz-node); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="224" y="192" font-size="12" font-family="ui-monospace, Menlo, monospace">id</text>
<text x="224" y="210" font-size="12" font-family="ui-monospace, Menlo, monospace" style="fill: var(--viz-c2)">user_id FK</text>
<text x="224" y="228" font-size="12" font-family="ui-monospace, Menlo, monospace">type</text>
<text x="224" y="246" font-size="12" font-family="ui-monospace, Menlo, monospace">url</text>
<line x1="57" y1="148" x2="118" y2="113" style="stroke: var(--viz-c2); stroke-width: 1.5; fill: none" marker-end="url(#c2im-a)"/>
<line x1="161" y1="148" x2="162" y2="113" style="stroke: var(--viz-c2); stroke-width: 1.5; fill: none" marker-end="url(#c2im-a)"/>
<line x1="268" y1="148" x2="206" y2="113" style="stroke: var(--viz-c2); stroke-width: 1.5; fill: none" marker-end="url(#c2im-a)"/>
<text x="162" y="278" text-anchor="middle" font-size="13" font-weight="700">1 profile = rows in 4 tables</text>
<text x="162" y="296" text-anchor="middle" font-size="12" style="fill: var(--viz-muted)">read = a 4-way join, or 4 queries</text>
<line x1="330" y1="8" x2="330" y2="296" style="stroke: var(--viz-line); stroke-width: 1; fill: none"/>
<rect x="436" y="12" width="104" height="34" rx="8" style="fill: var(--viz-c1-soft); stroke: var(--viz-c1); stroke-width: 1.5"/>
<text x="488" y="34" text-anchor="middle" font-size="13" font-weight="700">user 251</text>
<path d="M488 46 L386 96 M488 46 L485 96 M488 46 L584 96" style="fill: none; stroke: var(--viz-muted); stroke-width: 1.5"/>
<rect x="338" y="96" width="96" height="30" rx="6" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="386" y="115" text-anchor="middle" font-size="12">positions[]</text>
<rect x="437" y="96" width="96" height="30" rx="6" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="485" y="115" text-anchor="middle" font-size="12">education[]</text>
<rect x="536" y="96" width="96" height="30" rx="6" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="584" y="115" text-anchor="middle" font-size="12">contact_info{}</text>
<path d="M348 126 V196 M348 160 H356 M348 196 H356 M447 126 V196 M447 160 H455 M447 196 H455 M546 126 V196 M546 160 H554 M546 196 H554" style="fill: none; stroke: var(--viz-muted); stroke-width: 1.3"/>
<rect x="356" y="146" width="78" height="28" rx="5" style="fill: var(--viz-node); stroke: var(--viz-node-stroke); stroke-width: 1.2"/>
<text x="395" y="165" text-anchor="middle" font-size="12">Engineer</text>
<rect x="356" y="182" width="78" height="28" rx="5" style="fill: var(--viz-node); stroke: var(--viz-node-stroke); stroke-width: 1.2"/>
<text x="395" y="201" text-anchor="middle" font-size="12">Intern</text>
<rect x="455" y="146" width="78" height="28" rx="5" style="fill: var(--viz-node); stroke: var(--viz-node-stroke); stroke-width: 1.2"/>
<text x="494" y="165" text-anchor="middle" font-size="12">State U</text>
<rect x="455" y="182" width="78" height="28" rx="5" style="fill: var(--viz-node); stroke: var(--viz-node-stroke); stroke-width: 1.2"/>
<text x="494" y="201" text-anchor="middle" font-size="12">College</text>
<rect x="554" y="146" width="78" height="28" rx="5" style="fill: var(--viz-node); stroke: var(--viz-node-stroke); stroke-width: 1.2"/>
<text x="593" y="165" text-anchor="middle" font-size="12">blog</text>
<rect x="554" y="182" width="78" height="28" rx="5" style="fill: var(--viz-node); stroke: var(--viz-node-stroke); stroke-width: 1.2"/>
<text x="593" y="201" text-anchor="middle" font-size="12">website</text>
<text x="486" y="278" text-anchor="middle" font-size="13" font-weight="700">1 profile = 1 document</text>
<text x="486" y="296" text-anchor="middle" font-size="12" style="fill: var(--viz-muted)">read = 1 lookup by key</text>
</svg>`,
        },
        {
          type: "code",
          lang: "json",
          title: "User 251 as one JSON document",
          code: `{
  "user_id": 251,
  "first_name": "Maya",
  "last_name": "Okafor",
  "summary": "Backend engineer who likes boring, reliable databases.",
  "region_id": "r:204",
  "industry_id": 47,
  "positions": [
    { "job_title": "Staff Engineer",   "org": "Northwind Logistics" },
    { "job_title": "Software Intern",  "org": "Tailspin Toys" }
  ],
  "education": [
    { "school_name": "State University",       "start": 2008, "end": 2012 },
    { "school_name": "Lakeside Community College", "start": 2006, "end": 2008 }
  ],
  "contact_info": {
    "blog":    "https://maya.example.com",
    "website": "https://okafor.example.dev"
  }
}`,
          caption: "Arrays hold the one-to-many parts, and a nested object holds the contact links. Notice that <code>region_id</code> and <code>industry_id</code> are already IDs. Each <code>org</code> is a plain string. The next section explains why that difference matters.",
        },
        {
          type: "text",
          html: `<h3>Locality: one read instead of a join</h3>
<p>The normalized schema gives the database two ways to render a profile. It can join <code>users</code> with three child tables, or answer several separate queries. Those queries may touch different places on disk. The document needs one lookup by key, with everything stored together. This property is <strong>locality</strong>, the document model's main performance argument for tree-shaped data. <a href="#/ch2/learn/locality-and-convergence">Locality, simpler code, and convergence</a> shows where it stops paying off.</p>
<h3>What "impedance mismatch" really means</h3>
<p>The term comes from electronics. Joining two circuits whose impedances don't match wastes power at the connection. Here, the connection is the boundary between objects in memory and rows in tables. The mismatch has three parts:</p>
<ul>
<li><strong>Shape:</strong> objects nest collections inside each other, while relations are flat sets of rows.</li>
<li><strong>Identity:</strong> an object uses a memory reference, while a row uses a key value.</li>
<li><strong>Navigation:</strong> code follows a reference such as <code>position.company</code>, while the database performs a join.</li>
</ul>
<p>Object-relational mapping frameworks such as Hibernate for Java and Active Record for Ruby on Rails remove most of the translation boilerplate. They can't make these differences disappear. The best-known symptom is the <strong>N+1 queries problem</strong>:</p>`,
        },
        {
          type: "code",
          lang: "pseudocode",
          title: "N+1 queries from lazy loading (generic ORM pseudocode)",
          code: `user = User.find(251)              # query 1:  SELECT * FROM users WHERE id = 251
for job in user.positions:         # query 2:  SELECT * FROM positions WHERE user_id = 251
    show(job.title, job.company.name)
                                   # queries 3..14, one per position:
                                   #           SELECT * FROM companies WHERE id = ?

# 12 positions -> 1 + 1 + 12 = 14 round trips to render one profile`,
        },
        {
          type: "text",
          html: `<p>Loading a collection lazily costs one query. The N comes from touching a lazy association on each element. The name counts one query for a list plus one per element. Here there's an extra query for the user too. A profile with 12 positions costs 14 round trips. A search page showing 20 profiles can cost hundreds. Each query is fast on its own, so nobody notices until latency creeps up under load.</p>
<p>The fix is a loading strategy, not a new database. Eager loading or batching replaces the per-row lookups with one <code>IN (…)</code> query. Rails has <code>includes</code> and <code>preload</code>; JPA and Hibernate have fetch joins and entity graphs. Plain SQL can fetch the whole page in a single join. N+1 comes from lazy loading in an ORM, not from a limitation of the relational model.</p>
<p>JSON brings encoding problems of its own, such as ambiguous number precision and no built-in schema. Chapter 4 covers them. The tree above has a weak spot too. It stays clean only while every child belongs to exactly one parent. Look at the <code>org</code> strings. Many profiles name the same employer. The next section shows how that one shared fact breaks the tree.</p>`,
        },
        {
          type: "realworld",
          items: [
            {
              org: "Ruby on Rails / Hibernate",
              title: "N+1 is common enough to have tooling",
              tag: "ORM",
              html: `<p>Rails provides <code>includes</code>, <code>preload</code> and <code>eager_load</code> to load associations up front. Hibernate/JPA offer fetch joins and entity graphs. The popular Rails gem Bullet specifically detects N+1 queries during development.</p>`,
            },
            {
              org: "PostgreSQL",
              title: "Option 2, built in",
              year: "2012–2014",
              tag: "JSON",
              html: `<p>In 2012, PostgreSQL 9.2 added a <code>json</code> type. Version 9.3 added JSON operators and functions in 2013. Version 9.4 added the binary, indexable <code>jsonb</code> type in 2014. A profile's nested parts can live in one column. A GIN index can answer a containment query, such as finding "profiles listing State University".</p>`,
            },
            {
              org: "LinkedIn Espresso",
              title: "A document store at a professional network",
              year: "2013",
              tag: "paper",
              html: `<p>LinkedIn built Espresso, a distributed document store whose documents follow Avro schemas. The SIGMOD 2013 paper "On Brewing Fresh Espresso: LinkedIn's Distributed Data Serving Platform" describes it. It shows a document-oriented design serving data at a large professional network.</p>`,
            },
          ],
        },
        {
          type: "callout",
          tone: "modern",
          html: `<p>Today, much of the tree-versus-tables translation happens in the API layer instead of the ORM. Facebook open-sourced GraphQL in 2015. A GraphQL client can ask for a tree-shaped result, such as a user with positions and each position's company. Per-field resolvers fetch the pieces from tables or other services. Naive resolvers reproduce N+1 one layer up. Facebook's companion DataLoader library avoids that by batching and caching lookups within a request.</p>
<p>Meanwhile, JSONB columns have made the "queryable document column" option mainstream. Tables versus documents is now often a per-column decision, rather than a per-database one.</p>`,
        },
        {
          type: "tradeoffs",
          title: "Storing the profile as one document",
          prosLabel: "What you gain",
          consLabel: "What you pay",
          pros: [
            "One read fetches the whole profile (locality): no joins, no N+1.",
            "The stored shape matches the objects in code, so there's no mapping layer to write and debug for the tree.",
            "New fields can be added without a migration (with a catch; see \"Schemaless isn't schema-free\").",
            "A whole profile is easy to keep on one partition when the data is spread over machines (Chapter 6).",
          ],
          cons: [
            "Shared facts (employers, schools, regions) end up copied into many documents unless you reference them by ID.",
            "Questions that cut across trees (\"everyone who studied at State University\") need indexes on embedded fields, or a scan.",
            "You can't point directly at a nested item; you address it by a path inside its parent.",
            "Reads and updates usually handle the whole document, which wastes work as documents grow large.",
          ],
        },
        {
          type: "callout",
          tone: "interview",
          html: `<p>Expect to define the object-relational impedance mismatch. Then expect a follow-up: would you pick a document database to avoid it? Interviewers are testing whether you can connect the mechanism to the choice. A good answer covers four things. Define the mismatch concretely through shape, identity and navigation. Name N+1 with the right arithmetic: 1 + 1 + N. Give the fixes: eager loading, batching or a join. Add how you'd catch it: query logs, APM traces or a detector like Bullet.</p>
<p>Then add the nuance. Documents remove translation only for tree-shaped data loaded as a unit. Once employers, tags or other users are shared between records, you're back to references and joins.</p>`,
        },
        {
          type: "quiz",
          q: "A profile page shows a user with 12 positions and each company's name. The ORM lazy-loads every association. How many queries does one page view issue? What would an embedded document change?",
          options: [
            "1 query: ORMs always join associations automatically.",
            "About 14: 1 for the user, 1 for the positions collection, then 1 per position for its company, 12 total. An embedded document returns the user and positions in one read. Each company name then becomes a copy stored inside the profile.",
            "25: one query per position, one per company, plus one for the user.",
            "None after the first view, so the data model doesn't matter.",
          ],
          answer: 1,
          explain: "Loading a collection lazily is one query. The N comes from touching one lazy association per element. So there's one list query, one per element, and the initial user query. Option C double-counts: the 12 positions arrive together in one query, not one each. Embedding gives one read with locality, but copies shared company names into every profile. That's exactly the next section's problem. Eager loading or a single SQL join would also fix the query count without changing the data model.",
        },
      ],
    },
    // ------------------------------------------------------------------
    {
      id: "many-to-one",
      title: "IDs, not strings: why many-to-one pulls you back to joins",
      kicker: "Relational vs document",
      concepts: ["many-to-one-many-to-many", "normalization", "denormalization", "application-side-join"],
      blocks: [
        { type: "callout", tone: "insight", title: "In plain words", html: `<p>People share employers, schools and places, so copying their names into every profile creates trouble when anything changes. Store each shared fact once and use IDs to point to it, then decide who puts the pieces back together.</p>` },
        {
          type: "problem",
          html: `<p>Why did the profile store <code>region_id</code> rather than a region name? Imagine region were a plain string, like <code>org</code>, typed freehand by every user. The same place could appear as "Greater Seattle Area", "Seattle area", "Seattle, WA" and "Greater Seatle Area". You couldn't tell the many towns called Springfield apart. Renaming a region would mean rewriting millions of copies. Translating the site would mean translating every user's free text. A search for engineers in Washington state wouldn't know that Seattle is in it.</p>
<p>The obvious fix is an ID pointing to one canonical record. Many users point to one region, a <strong>many-to-one</strong> relationship. But that breaks the tree. The region belongs to no single profile. A document database must either copy it into every profile or store the ID and look it up separately. Without database joins, your application does that lookup itself.</p>
<p>Data gets more connected over time, never less. Employers become company pages, users recommend each other, and the tree turns into a graph.</p>`,
        },
        {
          type: "idea",
          html: `<p>Anything meaningful to humans that might change belongs in exactly one place, referenced by an ID. That removes duplication, a practice called <strong>normalization</strong>. Reads then need <strong>joins</strong>. Relational databases do them natively; early document databases pushed them into application code.</p>`,
        },
        {
          type: "text",
          html: `<h3>Five reasons to store an ID instead of text</h3>
<p>This is why sign-up forms offer a dropdown or autocomplete for region and industry, not a free-text box. The user picks from a standardized list and the form stores an ID. You get:</p>
<ul>
<li><strong>Consistent style and spelling</strong> across all profiles.</li>
<li><strong>No ambiguity</strong> when several places share a name.</li>
<li><strong>Easy updates:</strong> the name lives in one place. Cities do get renamed, often after a political change. One write then fixes every profile.</li>
<li><strong>Localization:</strong> translate the list once, and every profile shows the region in the reader's language.</li>
<li><strong>Better search:</strong> record once that Seattle is in Washington, and a Washington search finds Seattle profiles too.</li>
</ul>
<p>Behind all five sits <strong>duplication</strong>. An ID carries no meaning, so nothing forces it to change. Names, spellings and labels do change, though. Copy one into many records, and every copy must change with it. That's extra write work, and if some copies get missed, the records disagree. That disagreement is an <strong>update anomaly</strong>, and removing the duplication behind it is <strong>normalization</strong>.</p>
<p>You don't need the textbook normal forms to apply the idea. Suppose you store the same value in many places when you could store it once and reference it. Then the schema isn't normalized.</p>
<h3>Three shapes of relationship</h3>
<p><strong>One-to-many:</strong> a user has many positions, and each position belongs to one user. That fits a tree. <strong>Many-to-one:</strong> many users live in one region or work at one company. The shared record has no single parent, so it doesn't fit a tree. <strong>Many-to-many:</strong> users recommend other users. People work at many organizations, and each organization employs many people. That's a graph.</p>`,
        },
        {
          type: "diagram",
          title: "When profiles start pointing at things",
          caption: "Each profile still nests its own positions: one-to-many. But many positions point to one shared employer by ID: many-to-one. A recommendation links one user's profile to another's: many-to-many. Neither of those last two relationships fits inside a single tree.",
          svg: `<svg viewBox="0 0 640 312" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Two profile documents, Ana and Ben, each with a nested position that references the shared organization Acme Corp by id o1; Ben's profile recommends Ana's">
<defs>
<marker id="c2mo-c3" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" style="fill: var(--viz-c3)"/></marker>
<marker id="c2mo-c5" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" style="fill: var(--viz-c5)"/></marker>
</defs>
<rect x="16" y="12" width="236" height="100" rx="10" style="fill: var(--viz-node); stroke: var(--viz-node-stroke); stroke-width: 1.5"/>
<text x="30" y="34" font-size="13" font-weight="700">Ana · profile document</text>
<rect x="30" y="46" width="208" height="54" rx="6" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="40" y="66" font-size="12" font-weight="700">positions[ ]</text>
<text x="40" y="88" font-size="12" font-family="ui-monospace, Menlo, monospace">Engineer · org_id: o1</text>
<rect x="16" y="170" width="236" height="100" rx="10" style="fill: var(--viz-node); stroke: var(--viz-node-stroke); stroke-width: 1.5"/>
<text x="30" y="192" font-size="13" font-weight="700">Ben · profile document</text>
<rect x="30" y="204" width="208" height="54" rx="6" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="40" y="224" font-size="12" font-weight="700">positions[ ]</text>
<text x="40" y="246" font-size="12" font-family="ui-monospace, Menlo, monospace">Analyst · org_id: o1</text>
<line x1="70" y1="168" x2="70" y2="116" style="stroke: var(--viz-c5); stroke-width: 2; fill: none" marker-end="url(#c2mo-c5)"/>
<text x="82" y="146" font-size="12" font-weight="600" style="fill: var(--viz-c5)">recommends</text>
<rect x="420" y="96" width="204" height="84" rx="10" style="fill: var(--viz-c3-soft); stroke: var(--viz-c3); stroke-width: 1.5"/>
<text x="522" y="124" text-anchor="middle" font-size="14" font-weight="700">Acme Corp</text>
<text x="522" y="146" text-anchor="middle" font-size="12">id o1 · logo · page · news</text>
<text x="522" y="166" text-anchor="middle" font-size="12" style="fill: var(--viz-muted)">stored once</text>
<line x1="240" y1="84" x2="416" y2="127" style="stroke: var(--viz-c3); stroke-width: 1.8; fill: none" marker-end="url(#c2mo-c3)"/>
<line x1="240" y1="240" x2="416" y2="152" style="stroke: var(--viz-c3); stroke-width: 1.8; fill: none" marker-end="url(#c2mo-c3)"/>
<text x="330" y="96" text-anchor="middle" font-size="12" style="fill: var(--viz-c3)">org_id</text>
<text x="310" y="150" text-anchor="middle" font-size="12" font-weight="600" style="fill: var(--viz-c3)">many positions → one org</text>
<rect x="16" y="291" width="14" height="10" rx="2" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.2"/>
<text x="36" y="300" font-size="12">one-to-many: nested</text>
<rect x="186" y="291" width="14" height="10" rx="2" style="fill: var(--viz-c3-soft); stroke: var(--viz-c3); stroke-width: 1.2"/>
<text x="206" y="300" font-size="12">many-to-one: shared entity</text>
<line x1="400" y1="296" x2="414" y2="296" style="stroke: var(--viz-c5); stroke-width: 2.5; fill: none"/>
<text x="420" y="300" font-size="12">many-to-many: users ↔ users</text>
</svg>`,
        },
        {
          type: "text",
          html: `<h3>Who does the join?</h3>
<p>In a relational database, referring to a region or company by ID is routine. You use a foreign key and join at read time. Document databases of the book's era had weak join support or none, because one-to-many trees don't need joins. A many-to-one reference therefore meant an <strong>application-side join</strong>. Fetch the profile and collect its org IDs. Fetch those orgs in a second request, then stitch the results together in code. Small, slow-changing lists such as regions and industries can be cached in application memory to save the round trip. Even then, the joining work has moved from the database into your code.</p>
<p>The pressure only grows. Organizations and schools become entities with their own pages, a logo and a news feed. A position should then reference the organization instead of holding its name as a string. Now add recommendations. One user endorses another, and the page must show the recommender's <em>current</em> name and photo. That's a many-to-many relationship between users. Data that started as independent trees is now a web of references.</p>
<p>The visualization below puts the choices side by side. On the left are six profile documents, using embedded employer names or references. On the right is the same data in three normalized tables.</p>`,
        },
        {
          type: "viz",
          id: "ch2/normalize-or-embed",
          title: "Embed or reference?",
          caption: "Pick an operation and press <b>▶ Run</b>. First <b>Load Ana's profile</b>. Then <b>Rename Acme</b> with <b>Crash mid-write</b> switched on. Then <b>Who worked at Acme?</b> Repeat all of it with <b>Reference ids</b>. Notice that embedding wins the load: 1 read against 5 joined rows. The crash leaves two profiles still saying \"Acme Corp\". The reverse query searches for the new name and silently skips them. The relational row and the reference design rename with one write that can't be half-done.",
        },
        {
          type: "text",
          html: `<p>The four experiments tell the whole story:</p>
<ul>
<li><strong>Load a profile.</strong> Embedding wins: one document and one read, against five rows joined from three tables. With references, your code makes a second request for the organizations. That's the application-side join.</li>
<li><strong>Rename Acme.</strong> Normalization wins: one write to one row. The embedded design must find and rewrite every copy. That's 4 of 6 profiles here, and potentially millions in production.</li>
<li><strong>Crash mid-rename.</strong> Two profiles say "Acme Inc" and two still say "Acme Corp". That's the update anomaly, made visible. An update spanning several documents isn't atomic unless you wrap it in a transaction.</li>
<li><strong>Who worked at Acme?</strong> Profiles are trees rooted at users, so the reverse question scans them unless you index the embedded field. After a half-done rename, it's worse. Searching for "Acme Inc" silently misses profiles that still say "Acme Corp". Real document databases support that index. A MongoDB multikey index covers every array element, such as <code>positions.org_id</code>. The demo just has no such index. In production, you have to plan for one.</li>
</ul>
<h3>Denormalization is a trade, not a sin</h3>
<p>None of this means "never copy". <strong>Denormalization</strong> means storing a copy on purpose, and it's a legitimate way to speed up reads. Keep the org ID, plus a copy of the display name and logo URL. The profile page can then render without a join. MongoDB's data-modeling guidance calls this the <em>extended reference</em> pattern. It works best for fields that rarely change and are only displayed.</p>
<p>Be clear about what you bought, though. A denormalized copy is a cache. It goes stale when the source changes, and every rename fans out into many writes. Something must keep the copies in step. That could be a background job. Better options include change data capture from the source of truth (Chapter 11), which feeds derived views (Chapter 12). Multi-record transactions in Chapter 7 update several records together safely.</p>`,
        },
        {
          type: "compare",
          title: "Embed, reference, or both?",
          items: [
            {
              title: "Embed",
              tone: "ok",
              html: `<p>The child is <strong>owned by one parent</strong>, <strong>bounded</strong> in size, and <strong>read together</strong> with it; it's rarely updated on its own.</p><p><em>Examples:</em> a profile's contact links, an order's line items.</p>`,
            },
            {
              title: "Reference",
              tone: "info",
              html: `<p>The child is <strong>shared</strong> by many parents, <strong>unbounded</strong> (comments, events), <strong>updated independently</strong>, or <strong>queried on its own</strong> ("all users at Acme").</p><p><em>Examples:</em> a position's company, a post's comments.</p>`,
            },
            {
              title: "Reference + copy",
              tone: "warn",
              html: `<p>A hot read path needs a display field that <strong>rarely changes</strong>, and you can tolerate brief staleness and run a sync job.</p><p><em>Example:</em> <code>org_id</code> plus a copied company name and logo.</p>`,
            },
          ],
        },
        {
          type: "realworld",
          items: [
            {
              org: "Wikidata",
              title: "IDs at planetary scale",
              tag: "knowledge base",
              html: `<p>Every Wikidata entity has a language-independent identifier. For example, Q42 is Douglas Adams. Labels in many languages hang off that single ID. Localization and renames happen in one place. That's the book's argument for standardized lists, applied to a whole encyclopedia.</p>`,
            },
            {
              org: "Amazon DynamoDB",
              title: "Single-table design",
              tag: "denormalization",
              html: `<p>DynamoDB's "single-table design" was popularized by AWS re:Invent talks and Alex DeBrie's <em>The DynamoDB Book</em> (2020). It stores differently typed items that are read together under one partition key. A single Query then returns a pre-joined "item collection". It's denormalization designed around access patterns known in advance.</p>`,
            },
            {
              org: "Apache Cassandra",
              title: "Query-first modeling",
              tag: "wide-column",
              html: `<p>Cassandra's data-modeling guidance starts from the queries. Design one table per query and denormalize data across those tables, because CQL has no joins. The cost: every write must update each table that holds a copy.</p>`,
            },
          ],
        },
        {
          type: "callout",
          tone: "modern",
          html: `<p>Document databases have since conceded that many-to-one data needs database joins. In 2015, MongoDB 3.2 added <code>$lookup</code>, a left outer join inside the aggregation pipeline. Version 3.4 added the recursive <code>$graphLookup</code> in 2016. MongoDB 4.0 added multi-document ACID transactions for replica sets in 2018. MongoDB 4.2 added them for sharded clusters in 2019.</p>
<p>A rename touching many embedded copies can now be all-or-nothing, at a cost in throughput. The question is no longer whether you can join. It's which access patterns should pay for it.</p>`,
        },
        {
          type: "tradeoffs",
          title: "Normalizing a shared fact",
          prosLabel: "Store once, reference by ID",
          consLabel: "What it costs",
          pros: [
            "A change is one write, and it can't leave copies disagreeing.",
            "Consistent spelling, no ambiguity, easy localization and smarter search.",
            "Reverse questions (\"who worked at Acme?\") follow an index on the foreign key.",
            "Records stay smaller, with no copies to keep in sync.",
          ],
          cons: [
            "Every read that displays the fact needs a join, in the database or in your code.",
            "Application-side joins add round trips and code.",
            "Less locality: one page view reads several places on disk.",
            "Joins across partitions get expensive once data is spread over machines (Chapter 6).",
          ],
        },
        {
          type: "callout",
          tone: "mistake",
          html: `<p>Two embedding mistakes are especially common. The first is embedding <strong>mutable shared entities</strong>: employer names, product prices, user avatars and display names. They look like static strings on day one. The first change turns them into a fan-out rewrite and a source of disagreeing copies.</p>
<p>The second is embedding <strong>unbounded arrays</strong>. Imagine every comment inside a post document, or every event inside a user document. The document grows with each write. Every read drags the whole history along, until the document hits a hard ceiling. MongoDB caps a document at 16 MB. <a href="#/ch2/learn/locality-and-convergence">Locality, simpler code, and convergence</a> shows the fix.</p>`,
        },
        {
          type: "callout",
          tone: "interview",
          html: `<p>"Design the storage for a professional-network profile" is a classic. Interviewers want you to classify each relationship before naming a database. A good answer sorts them one by one. Positions, education and contact links are one-to-many and read with the profile, so embed them or use a JSON column. Companies, schools, regions and skills are many-to-one. Reference them by ID, perhaps with a denormalized display name. Recommendations and connections are many-to-many. Model those as their own records or edges, indexed in both directions.</p>
<p>Then volunteer the costs. Say who updates copied names after a company rebrands: change data capture or a background job. Explain how "who worked at X?" is indexed, and whether that update must be atomic.</p>`,
        },
        {
          type: "quiz",
          q: "You copied each employer's name into 50 million profile documents. One employer rebrands. What is the core problem?",
          options: [
            "The documents grow larger.",
            "The name is a many-to-one fact stored 50 million times. You must find and rewrite every copy. If the job dies partway, profiles disagree. A normalized design stores it once and can't have that anomaly.",
            "JSON can't represent a renamed string.",
            "The rebrand invalidates every index on the collection.",
          ],
          answer: 1,
          explain: "Duplicating changeable, human-meaningful data turns one logical update into many physical ones. Without a multi-document transaction, those updates aren't atomic. Option D is tempting because index entries holding the old name must change. That's a symptom of the copies, not the core problem. Indexes on other fields are untouched. Option A is false: a rename barely changes document size.",
        },
      ],
    },
    // ------------------------------------------------------------------
    {
      id: "repeating-history",
      title: "Document databases are repeating history, and history has a lesson",
      kicker: "History",
      concepts: ["hierarchical-model", "codasyl-network-model", "access-path"],
      blocks: [
        { type: "callout", tone: "insight", title: "In plain words", html: `<p>Today's document stores look a lot like database systems from the 1960s. The old systems taught us that someone must choose how to find data, and that choice should not fill your code.</p>` },
        {
          type: "problem",
          html: `<p>Picture a business system in 1975 built on a navigational database. This scenario is illustrative. The billing program reaches an invoice by starting at a customer record and following a chain of links. Its programmer picked and hard-coded that route. Then someone asks, "which customers bought product X last quarter?" If no convenient chain of links leads there, there's no query to write. A programmer must write a new navigation program. Or the schema must grow new links, and every program using the old ones must be checked.</p>
<p>IBM's IMS had an even more basic limit. It stored data as trees of nested records, much like JSON documents. A record with two parents, such as a course taken by many students, didn't fit. Developers had to duplicate it or cross-reference it by hand, with no joins to help. The network model let a record have several parents. That fixed the sharing problem but kept the hand navigation. The relational model attacked the real problem: <em>who</em> chooses the route to the data.</p>`,
        },
        {
          type: "idea",
          html: `<p>The network model made the programmer choose and hand-code the <strong>access path</strong>. The relational model gave that job to a <strong>query optimizer</strong>, built once for every application's benefit. That, more than tables themselves, is why relational won. Document and graph databases had to relearn the lesson.</p>`,
        },
        {
          type: "text",
          html: `<h3>The hierarchical model: everything is a tree</h3>
<p>IBM built its Information Management System (IMS) for stock-keeping in the Apollo space program. It began selling IMS in 1968. Through the 1970s, it was the leading database for business data processing. Its <strong>hierarchical model</strong> stores everything as trees. Records nest inside records, and every record has exactly one parent. Structurally, that's very close to a JSON document.</p>
<p>IMS had a document database's strengths and weaknesses. Nesting suits one-to-many data, but many-to-many data has no natural home. There were no joins to fall back on. A course taken by many students has many parents, which a tree can't express. Developers could duplicate the course under every student and keep the copies consistent. Or they could store references and resolve them by hand. Document databases hit the same problems decades later.</p>
<p>Two rival fixes emerged: the <strong>network model</strong> and the <strong>relational model</strong>. Their camps debated through much of the 1970s. The diagram contrasts all three models on the same students-and-courses data.</p>`,
        },
        {
          type: "diagram",
          title: "Three answers to \"a course has many students\"",
          caption: "Hierarchical: one parent per record, so the shared course is copied. Network: the course can have several parents, but a program walks a path chosen by its author. Relational: plain tables hold the data, and the optimizer chooses each query's path.",
          svg: `<svg viewBox="0 0 640 276" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Hierarchical model duplicates a shared course under each student; network model links one course to two students and navigates by a programmer-chosen path; relational model has tables and a query optimizer that picks paths">
<defs>
<marker id="c2rh-c2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" style="fill: var(--viz-c2)"/></marker>
<marker id="c2rh-w" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" style="fill: var(--viz-warn)"/></marker>
<marker id="c2rh-c1" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" style="fill: var(--viz-c1)"/></marker>
</defs>
<line x1="213" y1="8" x2="213" y2="268" style="stroke: var(--viz-line); stroke-width: 1; fill: none"/>
<line x1="427" y1="8" x2="427" y2="268" style="stroke: var(--viz-line); stroke-width: 1; fill: none"/>
<text x="106" y="22" text-anchor="middle" font-size="13" font-weight="700">Hierarchical (IMS)</text>
<rect x="16" y="40" width="64" height="30" rx="6" style="fill: var(--viz-node); stroke: var(--viz-node-stroke); stroke-width: 1.5"/>
<text x="48" y="60" text-anchor="middle" font-size="13" font-weight="700">Ana</text>
<rect x="112" y="40" width="84" height="30" rx="6" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="154" y="60" text-anchor="middle" font-size="13">DB101</text>
<rect x="112" y="82" width="84" height="30" rx="6" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="154" y="102" text-anchor="middle" font-size="13">OS201</text>
<path d="M80 55 H112 M96 55 V97 H112" style="fill: none; stroke: var(--viz-muted); stroke-width: 1.5"/>
<rect x="16" y="136" width="64" height="30" rx="6" style="fill: var(--viz-node); stroke: var(--viz-node-stroke); stroke-width: 1.5"/>
<text x="48" y="156" text-anchor="middle" font-size="13" font-weight="700">Ben</text>
<rect x="112" y="136" width="84" height="30" rx="6" style="fill: var(--viz-c2-soft); stroke: var(--viz-bad); stroke-width: 2.2"/>
<text x="154" y="156" text-anchor="middle" font-size="13">DB101</text>
<path d="M80 151 H112" style="fill: none; stroke: var(--viz-muted); stroke-width: 1.5"/>
<text x="154" y="186" text-anchor="middle" font-size="12" font-weight="600" style="fill: var(--viz-bad)">duplicated copy</text>
<text x="106" y="244" text-anchor="middle" font-size="13" font-weight="700">one parent per record</text>
<text x="106" y="262" text-anchor="middle" font-size="12" style="fill: var(--viz-muted)">shared records get copied</text>
<text x="320" y="22" text-anchor="middle" font-size="13" font-weight="700">Network (CODASYL)</text>
<path d="M265 29 H277 L271 37 Z" style="fill: var(--viz-warn); stroke: none"/>
<rect x="236" y="40" width="70" height="30" rx="6" style="fill: var(--viz-node); stroke: var(--viz-node-stroke); stroke-width: 1.5"/>
<text x="271" y="60" text-anchor="middle" font-size="13" font-weight="700">Ana</text>
<rect x="334" y="40" width="70" height="30" rx="6" style="fill: var(--viz-node); stroke: var(--viz-node-stroke); stroke-width: 1.5"/>
<text x="369" y="60" text-anchor="middle" font-size="13" font-weight="700">Ben</text>
<rect x="278" y="128" width="84" height="30" rx="6" style="fill: var(--viz-c2-soft); stroke: var(--viz-c2); stroke-width: 1.5"/>
<text x="320" y="148" text-anchor="middle" font-size="13">DB101</text>
<line x1="281" y1="70" x2="304" y2="124" style="stroke: var(--viz-warn); stroke-width: 2.2; stroke-dasharray: 5 4; fill: none" marker-end="url(#c2rh-w)"/>
<line x1="359" y1="70" x2="336" y2="124" style="stroke: var(--viz-c2); stroke-width: 1.8; fill: none" marker-end="url(#c2rh-c2)"/>
<text x="320" y="182" text-anchor="middle" font-size="12" style="fill: var(--viz-warn)">dashed: the access path</text>
<text x="320" y="198" text-anchor="middle" font-size="12" style="fill: var(--viz-warn)">the programmer chose</text>
<text x="320" y="214" text-anchor="middle" font-size="12" style="fill: var(--viz-warn)">▼ marks the cursor</text>
<text x="320" y="244" text-anchor="middle" font-size="13" font-weight="700">many parents allowed</text>
<text x="320" y="262" text-anchor="middle" font-size="12" style="fill: var(--viz-muted)">navigate by pointers</text>
<text x="534" y="22" text-anchor="middle" font-size="13" font-weight="700">Relational</text>
<rect x="452" y="36" width="164" height="32" rx="8" style="fill: var(--viz-c1-soft); stroke: var(--viz-c1); stroke-width: 1.5"/>
<text x="534" y="57" text-anchor="middle" font-size="13" font-weight="700">query optimizer</text>
<line x1="534" y1="68" x2="534" y2="94" style="stroke: var(--viz-c1); stroke-width: 1.8; fill: none" marker-end="url(#c2rh-c1)"/>
<text x="544" y="86" font-size="12" style="fill: var(--viz-c1)">picks paths</text>
<rect x="444" y="96" width="180" height="120" rx="8" style="fill: none; stroke: var(--viz-muted); stroke-width: 1.2; stroke-dasharray: 5 4"/>
<rect x="454" y="104" width="160" height="28" rx="4" style="fill: var(--viz-node); stroke: var(--viz-node-stroke); stroke-width: 1.2"/>
<text x="464" y="123" font-size="12"><tspan font-weight="700">students</tspan> (id, name)</text>
<rect x="454" y="142" width="160" height="28" rx="4" style="fill: var(--viz-node); stroke: var(--viz-node-stroke); stroke-width: 1.2"/>
<text x="464" y="161" font-size="12"><tspan font-weight="700">enrollments</tspan> (sid, cid)</text>
<rect x="454" y="180" width="160" height="28" rx="4" style="fill: var(--viz-node); stroke: var(--viz-node-stroke); stroke-width: 1.2"/>
<text x="464" y="199" font-size="12"><tspan font-weight="700">courses</tspan> (id, title)</text>
<text x="534" y="244" text-anchor="middle" font-size="13" font-weight="700">data in the open</text>
<text x="534" y="262" text-anchor="middle" font-size="12" style="fill: var(--viz-muted)">paths chosen automatically</text>
</svg>`,
        },
        {
          type: "text",
          html: `<h3>The network model: many parents, navigated by hand</h3>
<p>The network model came out of the Conference on Data Systems Languages (<strong>CODASYL</strong>). Several vendors built databases to its standard. It loosens the hierarchy's one rule: a record may have several parents. One "Greater Seattle Area" record can link to every user who lives there. Many-to-one and many-to-many relationships no longer need copies.</p>
<p>Those links weren't key values looked up at query time. They were closer to pointers persisted on disk. To reach a record, a program started at a root and walked chains of links. That route is the <strong>access path</strong>. A CODASYL program steered a cursor: loop over records, follow a link, then loop again.</p>
<p>The system tracked the current record of each type, called its "currency". What a command did depended on where the cursor happened to be. With many-to-many relationships, several routes could lead to the same record. The programmer had to keep track of all of them.</p>
<p>On the limited hardware of the 1970s, this was efficient. Queries along existing paths were concise and fast. The trouble was change. A new kind of question or a schema change altered the paths. Programmers then had to find and rewrite the navigation code that depended on them. Here's the flavor of it, using the opening scenario's question:</p>`,
        },
        {
          type: "code",
          lang: "pseudocode",
          title: "CODASYL-style pseudocode (illustrative, not exact CODASYL DML)",
          code: `-- Which customers bought product X last quarter?
-- The schema links customer -> orders -> order lines -> product,
-- so this program starts from customers and walks down.

FIND FIRST customer IN all-customers
WHILE found:
    FIND FIRST order WITHIN customer-orders        -- cursor moves to this customer's orders
    WHILE found:
        IF order.date IN last-quarter:
            FIND FIRST line WITHIN order-lines
            WHILE found:
                FIND OWNER WITHIN product-lines    -- follow the link up to the product
                IF product.code = 'X':
                    ADD current customer TO result -- "current" depends on cursor state
                FIND NEXT line WITHIN order-lines
        FIND NEXT order WITHIN customer-orders
    FIND NEXT customer IN all-customers`,
        },
        {
          type: "code",
          lang: "sql",
          title: "The same question in SQL",
          code: `SELECT DISTINCT c.name
FROM customers c
JOIN orders o      ON o.customer_id = c.id
JOIN order_lines l ON l.order_id = o.id
JOIN products p    ON p.id = l.product_id
WHERE p.code = 'X'
  AND o.order_date >= DATE '1975-07-01'
  AND o.order_date <  DATE '1975-10-01';`,
          caption: "The SQL names only the tables and conditions. The optimizer decides whether to start from product X or the customers, and which indexes to use.",
        },
        {
          type: "text",
          html: `<p>Notice what the pseudocode bakes in. It starts from customers because that's the path its author chose. It visits every recent order to answer a question about one product. An administrator might add a faster route from products to their order lines tomorrow. This program still won't use it until someone rewrites the code.</p>
<h3>The relational model: data in the open</h3>
<p>Codd's answer was to put every piece of data in plain view. A table is just a set of rows, with no nested levels to descend or chains of links to walk. Any rows can be selected by any condition, starting from any table. Inserting a row needs no links to be wired up.</p>
<p>Somebody still has to decide how to execute a query. Which table comes first? Which indexes and join algorithm should it use? In a relational database, the <strong>query optimizer</strong> decides. Its choices <em>are</em> the access path, chosen automatically and revised when data or indexes change.</p>
<p>To support a new kind of query, declare a new index. The optimizer considers it for every query. When its statistics say the index is cheaper, it uses it without application code changes. <a href="#/ch2/learn/declarative-queries">Say what, not how</a> explains how it decides.</p>
<p>A general-purpose optimizer is hard to build. Those in major relational databases embody decades of research and engineering. But each is built once, and every application on that database benefits. That's the deep reason relational won: <strong>data independence</strong>. What you ask is separate from how it's found.</p>
<h3>Where do document databases sit?</h3>
<p>Document databases revived one part of the hierarchical model: they nest one-to-many records, such as positions and education, inside the parent instead of in separate tables. For many-to-one and many-to-many relationships, though, they do what relational databases do. A record refers to another by a unique identifier: a foreign key in one, a document reference in the other. A join or follow-up queries resolve it at read time. They did not adopt CODASYL's pointer navigation.</p>
<p>Graph databases look most like CODASYL at first glance. But they differ in four important ways, covered in <a href="#/ch2/learn/triples-and-datalog">Graphs as facts</a>.</p>`,
        },
        {
          type: "compare",
          title: "Four models, one family resemblance",
          items: [
            {
              title: "Hierarchical (IMS)",
              tone: "warn",
              html: `<p>A tree of records, <strong>one parent each</strong>. Great for one-to-many. Many-to-many means duplicates or hand-made references, and there are no joins.</p>`,
            },
            {
              title: "Network (CODASYL)",
              tone: "bad",
              html: `<p>Records with <strong>many parents</strong>, joined by pointer-like links. Fast along existing paths, but the programmer chooses and hard-codes every access path, so new questions mean new code.</p>`,
            },
            {
              title: "Relational",
              tone: "ok",
              html: `<p>Flat tables, references by key, any row reachable by any condition. The <strong>optimizer chooses access paths</strong>, and a new index can help existing queries without code changes.</p>`,
            },
            {
              title: "Document",
              tone: "info",
              html: `<p><strong>Nested one-to-many</strong> like IMS; <strong>references by ID</strong> like relational, resolved by joins (<code>$lookup</code>) or follow-up queries. No pointer navigation.</p>`,
            },
          ],
        },
        {
          type: "realworld",
          items: [
            {
              org: "IBM IMS",
              title: "Not just history",
              year: "1968",
              tag: "hierarchical",
              html: `<p>IMS was built for the Apollo program's stock-keeping and first released commercially in 1968. IBM still sells and supports it on mainframes. Large organizations such as banks and insurers use it there. Hierarchical databases are not purely museum pieces.</p>`,
            },
            {
              org: "Charles Bachman / GE",
              title: "IDS and the CODASYL standard",
              year: "1960s",
              tag: "network",
              html: `<p>Bachman designed the Integrated Data Store (IDS) at General Electric in the 1960s. It strongly influenced the CODASYL network-model standard. He thought programmers should work with databases by navigating records through links.</p>`,
            },
            {
              org: "IBM System R",
              title: "Access path selection, automated",
              year: "1979",
              tag: "paper",
              html: `<p>IBM's System R project produced one of the first SQL implementations. It also produced the first widely cited cost-based optimizer. Selinger et al. described it in "Access Path Selection in a Relational Database Management System" (SIGMOD 1979). The paper's title names this section's idea exactly.</p>`,
            },
            {
              org: "Stonebraker's essays",
              title: "What goes around comes around",
              year: "2005, 2024",
              tag: "essay",
              html: `<p>Stonebraker and Hellerstein's "What Goes Around Comes Around" (2005) reviewed some 35 years of data-model proposals. They concluded that most re-proposed old ideas. Stonebraker and Pavlo's 2024 follow-up extended the argument to document, key-value and graph systems.</p>`,
            },
          ],
        },
        {
          type: "callout",
          tone: "history",
          title: "Two Turing Awards, two worldviews",
          html: `<p>Both sides of this debate won computing's highest prize. Charles Bachman received the 1973 Turing Award for his work on database technology. He titled his lecture "The Programmer as Navigator", meaning the programmer steers through the database along chains of records. Edgar Codd received the award in 1981 for the relational model. Its whole point was that programmers shouldn't have to navigate at all. The tension resurfaces whenever a new system asks developers to fix their access patterns up front.</p>`,
        },
        {
          type: "callout",
          tone: "interview",
          html: `<p>"Are document databases repeating the mistakes of IMS?" is a favorite senior-level question because no slogan answers it. Interviewers want you to weigh the resemblance and the differences. A good answer starts with <em>Partly.</em> Document databases share IMS's strength: nested one-to-many data with good locality. They also share its weakness: shared, many-to-many data needs copies or references.</p>
<p>But documents reference by ID, not by pointer, and joins or follow-up queries resolve those references. These databases support secondary indexes and declarative queries too, and over time they added <code>$lookup</code> and transactions. Here's the lasting lesson. When the database chooses how to find data instead of the programmer, systems adapt far better to new questions.</p>`,
        },
        {
          type: "quiz",
          q: "Why did the relational model beat CODASYL, even though CODASYL queries could be very fast?",
          options: [
            "Relational databases used less disk space.",
            "In CODASYL, programmers chose access paths in code. New queries or schema changes meant rewriting navigation. A relational optimizer chooses paths automatically. A new index can benefit queries without changing them.",
            "CODASYL couldn't represent many-to-many relationships.",
            "SQL was standardized before CODASYL.",
          ],
          answer: 1,
          explain: "The win was data independence: separating what you ask from how it's found. Option C is the tempting trap: the network model's whole point was allowing a record to have several parents, so it could represent many-to-many relationships. Its problem was that programs had to navigate them by hand. Option D is false: the CODASYL standards came first.",
        },
      ],
    },
    // ------------------------------------------------------------------
    {
      id: "schema-flexibility",
      title: "Schemaless isn't schema-free: it's a question of where the schema lives",
      kicker: "Relational vs document",
      concepts: ["schema-on-read-vs-schema-on-write"],
      blocks: [
        { type: "callout", tone: "insight", title: "In plain words", html: `<p>Flexible storage lets you change a record's shape without a migration, but old records keep their old shape. The structure doesn't disappear: it moves into every program that reads the data.</p>` },
        {
          type: "problem",
          html: `<p>Your app stores each user's full name in one <code>name</code> field. Now product wants separate first and last names. In a relational database, that's a migration. Use <code>ALTER TABLE</code> to add the columns, then <code>UPDATE</code> to fill them in by rewriting every row. On a large MySQL table in the early 2010s, the <code>ALTER</code> alone could rebuild the whole table and take hours. That's why GitHub and Percona built tools to run schema changes online.</p>
<p>In a document database, you simply start writing the new shape. But old documents still have the old shape. Every program that reads them must cope. That includes the analytics job another team wrote last year, which you've never seen. So-called schemaless stores still have a schema. It's implicit, enforced or not by every reader instead of the database.</p>`,
        },
        {
          type: "idea",
          html: `<p><strong>Schema-on-write</strong> checks structure when data enters. Bad data fails loudly and early, but every change needs a migration. <strong>Schema-on-read</strong> accepts anything and interprets it later. Change is cheap, but every reader inherits every shape ever written.</p>`,
        },
        {
          type: "text",
          html: `<h3>Two names for where the schema lives</h3>
<p>Document databases are often called <em>schemaless</em>, but the word misleads. Code that reads the data almost always assumes some structure. It expects <code>first_name</code> to exist and be a string. The schema is there. The real questions are where it lives and when it's checked.</p>
<ul>
<li><strong>Schema-on-write</strong> is the traditional relational approach. The schema is explicit and declared in the database. Every write is checked against it, and nonconforming data is rejected.</li>
<li><strong>Schema-on-read</strong> is the document approach. The structure is implicit and interpreted only when data is read. The database stores whatever it's given.</li>
</ul>
<p>The closest analogy is type checking in programming languages. Schema-on-write resembles static, compile-time checking, and schema-on-read resembles dynamic, runtime checking. Programmers have argued for decades about which is better, and the honest answer is that it depends on the situation. The same goes here.</p>
<h3>The same change, both ways</h3>
<p>In a document database, new code simply writes documents with the new fields. Every reader handles documents written before the change:</p>`,
        },
        {
          type: "code",
          lang: "javascript",
          title: "Document store: the reader copes with every shape",
          code: `// App v2 writes { first_name, last_name }. Older documents still hold { name }.
function displayFirstName(user) {
  if (typeof user.first_name === "string") {
    return user.first_name;                // written by app v2
  }
  if (typeof user.name === "string") {
    return user.name.split(" ")[0];        // written by app v1: convert on the fly
  }
  return "(unknown)";                      // a shape nobody planned for
}`,
        },
        {
          type: "code",
          lang: "sql",
          title: "Relational table: change the schema, then convert the rows",
          code: `ALTER TABLE users ADD COLUMN first_name text;            -- quick: a catalog change
UPDATE users SET first_name = split_part(name, ' ', 1);  -- slow: rewrites every row

-- MySQL equivalent of the backfill:
-- UPDATE users SET first_name = substring_index(name, ' ', 1);`,
        },
        {
          type: "text",
          html: `<p>The two SQL statements cost very different amounts. <code>ADD COLUMN</code> without a default is usually a quick metadata change. The database records the new column in its catalog and treats existing rows as NULL.</p>
<p>The <code>UPDATE</code> is slow on any database because it rewrites every row. Run it as one statement on a billion-row table, and you get hours of I/O. You also get a huge transaction and a flood of replication traffic.</p>
<p>When the book was written, MySQL was the notable exception for <code>ADD COLUMN</code>. Many <code>ALTER</code>s, including adding a column, rebuilt the entire table. A big table could face minutes or hours of disruption. Teams used external tools to work around that.</p>
<p>There's also a middle path. Skip the backfill and leave the new column NULL for old rows. Fill it at read time, exactly as the document code does. That's schema-on-read inside a relational database.</p>
<p>The visualization runs both designs side by side on the same events. Ship the new version and write a few users. Run the reader, then make a write with a typo.</p>`,
        },
        {
          type: "viz",
          id: "ch2/schema-on-read",
          title: "Where does the schema live?",
          caption: "Try <b>Ship v2</b>, then <b>+ Write user</b>. Next, press <b>▶ Run reader</b> with <b>Reader handles old {name} docs</b> off, then on. Finish with <b>+ Buggy write (typo)</b> and run the reader again. Notice that the table pays up front: a migration rewrites every row. It rejects the typo at the writer. The document store accepts every shape, so its errors surface later, in the reader.",
        },
        {
          type: "text",
          html: `<p>Two things stand out. First, the document store did nothing when v2 shipped, which is both its strength and its trap. The cost of change didn't disappear. It was put off until read time, and every reader pays it. A v2 reader that didn't know the old shape rendered every old document as <code>undefined</code>. That happened at read time, possibly inside another team's service.</p>
<p>Second, the document store silently accepted the typo. The table rejected it immediately. Schema-on-write turns a latent data bug into a loud one. It raises the error at the writer, where the person who caused it can fix it.</p>
<h3>When schema-on-read is the right call</h3>
<p>Schema-on-read genuinely wins when items in a collection don't all share one structure, for one of two reasons:</p>
<ul>
<li><strong>Many types of object</strong> make a table per type impractical. A catalog's TVs, shirts and books have different attributes, and new categories appear every month.</li>
<li><strong>Structure decided by someone else</strong> may change at any time. External systems you don't control include payment-provider webhooks, third-party event feeds and scraped pages.</li>
</ul>
<p>Before JSON columns, relational teams faked this flexibility with <strong>entity-attribute-value</strong> (EAV) tables. Their form was <code>(entity_id, attribute, value)</code>. EAV loses types and constraints. Reading one entity back takes a pivot or one self-join per attribute. A JSON or JSONB column is the modern, indexable version of the same escape hatch. See the interview question on <a href="#/ch2/interview/q-variable-attributes">storing variable product attributes</a>.</p>
<h3>When a schema is a feature</h3>
<p>Most records are expected to share a structure. An explicit schema then documents that structure without going stale. It also catches errors at the writer instead of a distant reader.</p>
<p>The price is migrations. On large tables, the safe approach is <strong>expand-contract</strong>, also called parallel change. Add the new columns as nullable, then deploy code that writes both old and new. Backfill old rows in small, throttled batches, then switch readers to the new columns. Finally, stop writing the old column and drop it once nothing reads it.</p>
<p>Be precise about what schema-on-write checks. Every row has the declared columns and types. That doesn't mean every reader understands what they mean. Renaming or repurposing a column still breaks old readers. That's why expand-contract keeps the old column until every reader has moved.</p>
<p>The same problem appears one layer down, in data encoded between services. Chapter 4's Avro writer's and reader's schemas deal with schema evolution. So do Protocol Buffers field tags. Both address backward and forward compatibility.</p>`,
        },
        {
          type: "realworld",
          items: [
            {
              org: "GitHub gh-ost",
              title: "Online migrations without triggers",
              year: "2016",
              tag: "MySQL",
              html: `<p>GitHub open-sourced gh-ost in 2016. It builds an altered copy of a table in the background. It applies ongoing changes by reading the MySQL binary log, not triggers, then cuts over. GitHub's announcement explains why. MySQL's own online <code>ALTER</code> caused replication lag and couldn't be paused or throttled. The trigger-based tools GitHub had used added load and lock contention on busy tables.</p>`,
            },
            {
              org: "Percona Toolkit",
              title: "pt-online-schema-change",
              tag: "MySQL",
              html: `<p>pt-online-schema-change creates an empty table copy with the new structure. Triggers keep it in sync. The tool copies rows in chunks, then atomically swaps the tables. The schema change doesn't block writes.</p>`,
            },
            {
              org: "MongoDB",
              title: "Opt-in schema-on-write",
              year: "2015–2017",
              tag: "validation",
              html: `<p>MongoDB 3.2 (2015) added document validation rules. Version 3.6 (2017) added <code>$jsonSchema</code> validators. A "schemaless" collection can now reject documents that don't match a declared JSON Schema.</p>`,
            },
          ],
        },
        {
          type: "callout",
          tone: "modern",
          html: `<p>The gap has narrowed from both sides. In 2018, PostgreSQL 11 made <code>ADD COLUMN</code> with a non-volatile <code>DEFAULT</code> metadata-only. A volatile default such as <code>clock_timestamp()</code> still rewrites the table. MySQL 8.0.12 added <code>ALGORITHM=INSTANT</code> for appending a column in 2018. Later 8.0 releases extended it to other positions. Document databases moved the other way with optional validators like MongoDB's.</p>
<p>Data lakes went through the same cycle. At first, queries applied schema-on-read to raw files. Table formats such as Delta Lake and Apache Iceberg then enforced and evolved a schema. Rewriting existing data stays expensive everywhere.</p>`,
        },
        {
          type: "tradeoffs",
          title: "Schema-on-read",
          prosLabel: "What it gives you",
          consLabel: "What it costs you",
          pros: [
            "Shape changes need no migration and no maintenance window.",
            "Heterogeneous records (many types, external payloads) are stored as they come.",
            "Old and new shapes coexist during a gradual rollout.",
            "No long-running backfill hammering the database and its replicas.",
          ],
          cons: [
            "Every reader must handle every shape ever written, forever or until a backfill.",
            "Errors surface late, in a reader far from the writer that caused them.",
            "No single place documents the structure; it's spread across code.",
            "Typos and wrong types are stored silently, and analytics must clean them at query time.",
          ],
        },
        {
          type: "callout",
          tone: "mistake",
          html: `<p>"It's schemaless, so we don't need to think about the schema." The schema still exists. It's spread across every piece of code that reads the data, undeclared and unversioned. You can't see it in one place. Teams that treat it as absent rediscover it through production errors.</p>
<p>Treat the implicit schema as real instead. Write it down and version it. Validate writes where you can, using a <code>$jsonSchema</code> validator or application validation. Plan backfills for old shapes instead of carrying legacy branches forever.</p>`,
        },
        {
          type: "callout",
          tone: "interview",
          html: `<p>"Split <code>users.name</code> into first and last names on a 2-billion-row table with zero downtime" is a common practical question. Interviewers want expand-contract, not one <code>ALTER</code> plus one <code>UPDATE</code>. A good answer walks through the steps. Add nullable columns, which is metadata-only on modern PostgreSQL and MySQL. Deploy dual writes.</p>
<p>Backfill in batches of a few thousand rows, walked by primary key and throttled by replica lag. Verify with counts and sampling. Move readers over behind a flag. Stop writing <code>name</code>, and drop it later.</p>
<p>Then mention the tools. Use gh-ost or pt-online-schema-change when MySQL must rebuild a table. Cover the edge cases too: names that don't split on a single space, and services you don't own that still read <code>name</code>.</p>`,
        },
        {
          type: "quiz",
          q: "Your MongoDB users collection contains three historical shapes of user document, and a new analytics job crashes on 2% of records. Which statement is most accurate?",
          options: [
            "MongoDB corrupted those documents.",
            "The schema existed all along, implicitly, in the readers. Under schema-on-read, the old shapes are every reader's responsibility: handle them at read time, backfill them, and/or add a validator for new writes.",
            "Moving the data into a PostgreSQL JSONB column would fix the old records automatically.",
            "With schema-on-write, the schema change would have been free.",
          ],
          answer: 1,
          explain: "Nothing is corrupt. The job's assumptions don't match shapes that were legitimately written earlier. Option C is tempting, but a JSONB column is also schema-on-read unless you add constraints. Moving the data changes none of its shapes. Option D is wrong because schema-on-write moves the cost to migration time, the backfill. It doesn't remove the cost.",
        },
      ],
    },
  ],
});
