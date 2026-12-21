// Soldes des comptes après une écriture sur une transaction (#66), sans connexion.
// La fausse base recalcule la vue v_soldes_comptes à chaque lecture (vueSoldesComptes dans outils.js).
// Départ (donneesInitiales) : Compte courant k1 = 1 000 + 2 000 − 4,20 − 650 = 2 345,80 € ;
// Livret k2 = 500,00 € ; patrimoine total = 2 845,80 €.
// Aucun rechargement de page dans ces parcours : c'est justement ce que le ticket corrige.
const {test,expect,nouvelleOperation}=require('./outils');

const COURANT='TEST QA Compte courant';
const LIVRET='TEST QA Livret';
const euros=v=>v.toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2})+' €';

const solde=(page,nom)=>page.locator('.compte-card',{hasText:nom}).locator('.compte-solde-actuel');
const patrimoine=page=>page.locator('#patrimoine-total');
const onglet=(page,nom)=>page.getByRole('button',{name:nom,exact:true}).click();

async function verifierSoldes(page,courant,livret){
  await onglet(page,'Comptes');
  await expect(solde(page,COURANT)).toHaveText(euros(courant));
  await expect(solde(page,LIVRET)).toHaveText(euros(livret));
  await expect(patrimoine(page)).toHaveText(euros(courant+livret));
  await onglet(page,'Transactions');
}

// Le focus automatique de la description arrive 100 ms après l'ouverture : on l'attend avant de remplir.
async function attendreModale(page){
  await expect(page.locator('#tx-modal')).toHaveClass(/open/);
  await expect(page.locator('#modal-tx-desc')).toBeFocused();
}
async function nouvelle(page,type,{desc,montant,compte,categorie}){
  await nouvelleOperation(page,type);
  await page.fill('#modal-tx-desc',desc);
  await page.fill('#modal-tx-amount',String(montant));
  if(compte) await page.selectOption('#modal-tx-compte',compte);
  if(categorie) await page.selectOption('#modal-tx-cat',categorie);
  await page.click('#tx-modal-save');
  await expect(page.locator('#tx-modal')).not.toHaveClass(/open/);
}
async function ouvrirExistante(page,desc){
  await page.locator('.tx-item',{hasText:desc}).click();
  await expect(page.locator('#tx-modal-title')).toHaveText(/^[−+] Modifier (la sortie|l'entrée)$/);
  await attendreModale(page);
}

test.beforeEach(async({app})=>{
  await verifierSoldes(app,2345.80,500);
});

test('entrée : le solde du compte augmente du montant, sans rechargement',async({app})=>{
  await nouvelle(app,'entrée',{desc:'TEST QA Remboursement',montant:'120.35',compte:'k2'});
  await verifierSoldes(app,2345.80,620.35);
});

test('sortie : le solde du compte diminue',async({app})=>{
  await nouvelle(app,'sortie',{desc:'TEST QA Pharmacie',montant:'12.5',compte:'k1'});
  await verifierSoldes(app,2333.30,500);
});

test('virement interne (#69) : sortie + entrée « Mouvement de compte », le départ diminue, l\'arrivée augmente, le patrimoine ne bouge pas',async({app})=>{
  await nouvelle(app,'sortie',{desc:'TEST QA Virement livret',montant:'300',compte:'k1',categorie:'cv'});
  await nouvelle(app,'entrée',{desc:'TEST QA Virement livret',montant:'300',compte:'k2',categorie:'cv'});
  await verifierSoldes(app,2045.80,800);
});

test('modification du montant et du compte : les deux comptes sont recalculés',async({app})=>{
  await ouvrirExistante(app,'TEST QA Boulangerie');              // sortie de 4,20 € sur le compte courant
  await app.fill('#modal-tx-amount','10');
  await app.selectOption('#modal-tx-compte','k2');
  await app.click('#tx-modal-save');
  await expect(app.locator('#tx-modal')).not.toHaveClass(/open/);
  await verifierSoldes(app,2350,490);
});

test('duplication : la copie est prise en compte dans le solde',async({app})=>{
  await ouvrirExistante(app,'TEST QA Boulangerie');
  await app.click('#tx-modal-dup');
  await attendreModale(app);
  await app.click('#tx-modal-save');
  await expect(app.locator('#tx-modal')).not.toHaveClass(/open/);
  await verifierSoldes(app,2341.60,500);
});

test('suppression : le solde revient à sa valeur précédente',async({app})=>{
  await nouvelle(app,'sortie',{desc:'TEST QA À supprimer',montant:'75',compte:'k1'});
  await verifierSoldes(app,2270.80,500);

  await ouvrirExistante(app,'TEST QA À supprimer');
  await app.click('#tx-modal-delete');
  await app.getByRole('button',{name:'Confirmer la suppression'}).click();
  await expect(app.locator('#tx-modal')).not.toHaveClass(/open/);
  await expect(app.locator('.tx-item',{hasText:'TEST QA À supprimer'})).toHaveCount(0);
  await verifierSoldes(app,2345.80,500);
});

test('erreur de chargement des comptes : message sur l\'onglet Comptes, liste des transactions à jour',async({app,base,journal})=>{
  journal.attendre(/loadComptes/);
  journal.attendre(/status of 400/);
  base.forcerErreurLecture('v_soldes_comptes','42501');
  await nouvelle(app,'sortie',{desc:'TEST QA Malgré l\'erreur',montant:'9',compte:'k1'});

  // La transaction est enregistrée et la liste est redessinée malgré l'échec des comptes.
  await expect(app.locator('.tx-item',{hasText:'TEST QA Malgré l\'erreur'})).toBeVisible();
  expect(base.tables.transactions.some(t=>t.description==='TEST QA Malgré l\'erreur')).toBe(true);

  await onglet(app,'Comptes');
  await expect(app.locator('#comptes-cards .modal-error')).toContainText('Chargement des comptes impossible');
  await expect(app.locator('#comptes-cards .modal-error')).toContainText('42501');
  await expect(patrimoine(app)).toHaveText('— €');

  // La lecture suivante réussit : les soldes reflètent l'opération.
  base.forcerErreurLecture('v_soldes_comptes',null);
  await onglet(app,'Transactions');
  await nouvelle(app,'sortie',{desc:'TEST QA Après l\'erreur',montant:'1',compte:'k1'});
  await verifierSoldes(app,2335.80,500);
});

test('solde initial « au soir du » : les opérations du jour même ne modifient pas le solde saisi, celles du lendemain oui',async({app,base})=>{
  const tx=(id,date,montant)=>({id,user_id:'x',description:'TEST QA '+id,montant,type:'sortie',date,compte_id:'k1',
    categorie_id:null,tricount:'non',epingle:false,note:null});
  base.tables.transactions.push(tx('soir-veille','2026-11-02',10),tx('soir-jour','2026-11-03',25));
  await onglet(app,'Comptes');
  await app.locator('.compte-card',{hasText:COURANT}).locator('[data-edit-compte-id]').click();
  await app.fill('#modal-c-solde-initial','800,00');
  await app.fill('#modal-c-date-solde-initial','2026-11-03');
  await app.click('#compte-modal-save');
  await expect(app.locator('#compte-modal')).not.toHaveClass(/open/);
  await expect(solde(app,COURANT)).toHaveText(euros(800));
  // Une opération du lendemain compte normalement
  await onglet(app,'Transactions');
  await nouvelle(app,'sortie',{desc:'TEST QA Lendemain',montant:'50',compte:'k1'});
  await onglet(app,'Comptes');
  await expect(solde(app,COURANT)).toHaveText(euros(750));
});
