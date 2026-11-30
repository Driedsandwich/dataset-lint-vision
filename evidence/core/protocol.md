# Evaluation protocol

The primary comparison is five healthy folds and five exact-color-matched shortcut folds. The original-color shortcut is a separate positive control. In each scenario the same photo subjects reappear in two independent scene types. The healthy labels come from Oxford’s published cat/dog species annotations. The shortcut labels come from the EuroSAT background class assigned by construction. Group all renditions of each pet and its distinct two scene images in the same fold.

Train a nearest-centroid probe on normalized CLIP embeddings of the original images from the four training folds. Apply the fixed probe to the held-out originals, the same images with the segmented background filled with neutral gray, and the same pets on the other held-out background. Use balanced accuracy. Raise a warning if the original score is at least chance plus 20 percentage points and hiding the background costs at least 20 points. Report swap accuracy as a second intervention.

For the non-AI comparison, train a nearest-centroid rule on background RGB means and normalized joint RGB histogram bins. A warning requires held-out label accuracy from the colors alone of at least chance plus 20 percentage points. This baseline gets the same region mask as the vision probe and sees only its background pixels.

Primary pass requires better warning discrimination from CLIP, correct CLIP warnings on a majority of matched shortcut folds, no CLIP warnings on a majority of healthy folds, and missed color warnings on a majority of matched shortcut folds. Each fold decision is a trial. Fold training splits overlap, so these trials are descriptive. Source selection uses a predetermined seeded ordering and a minimum usable trimap area. It does not use probe results.
